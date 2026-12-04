import * as THREE from 'three';
import { FACTORY_LOOK as look } from '../config/playtest.ts';
import type { Parameters } from '../config/parameters.ts';
import type { CombatState } from '../simulation/combat.ts';
import { clamp, wrapAngle } from '../simulation/math.ts';
import type { State } from '../simulation/world.ts';

const ellipsoid = new THREE.SphereGeometry(1, 12, 8);
const material = (color: number, emissive = 0) =>
  new THREE.MeshStandardMaterial({ color, emissive, roughness: 0.83 });
const skin = material(0xefc6a1);
const hair = material(0x788247);
const seams = material(0x655644);
const leather = material(0x514031);
const linen = material(0xe0ceb3);
const shorts = material(0x514439);
const cloakFabric = material(0x505c36);
const cloakInner = material(0x737650);
const trim = material(0xb09a61);
const lens = material(0x314755, 0x17222b);
const eye = material(0x332c25);
const primary = material(0xc1c68d);
const secondary = material(0x9ba564);
const coverts = material(0x657642);

function oval(parent: THREE.Group, surface: THREE.Material,
  x: number, y: number, z: number, w: number, h: number, d: number) {
  const mesh = new THREE.Mesh(ellipsoid, surface);
  mesh.position.set(x, y, z);
  mesh.scale.set(w, h, d);
  parent.add(mesh);
  return mesh;
}

const featherShape = new THREE.Shape();
featherShape.moveTo(0, 0);
featherShape.bezierCurveTo(0.22, 0.19, 0.75, 0.19, 1, 0.02);
featherShape.bezierCurveTo(0.77, -0.09, 0.45, -0.19, 0.12, -0.09);
featherShape.quadraticCurveTo(-0.05, -0.05, 0, 0);
const feather = new THREE.ExtrudeGeometry(featherShape, {
  depth: 0.034, bevelEnabled: false, curveSegments: 5,
});

function plumage(parent: THREE.Group, surface: THREE.Material,
  x: number, y: number, z: number, length: number, width: number, angle: number) {
  const mesh = new THREE.Mesh(feather, surface);
  mesh.position.set(x, y, z);
  mesh.scale.set(length, width, 1);
  mesh.rotation.z = angle;
  parent.add(mesh);
}

function shoulderWing(side: number) {
  const joint = new THREE.Group();
  joint.position.set(side * 0.23, 0.26, -0.02);
  const feathers = new THREE.Group();
  feathers.scale.x = side;
  joint.add(feathers);
  // 羽軸を肩側から並べる。飛行中にはこの翼が腕のシルエットを置き換える。
  for (let i = 0; i < 7; i++) {
    plumage(feathers, primary, 0.56 - 0.056 * i, 0.1 - 0.01 * i, -0.025,
      1.19 - 0.077 * i, 0.7, 0.05 - 0.156 * i);
    plumage(feathers, secondary, 0.36 - 0.039 * i, 0.14 - 0.008 * i, 0.016,
      1.02 - 0.07 * i, 0.63, 0.14 - 0.14 * i);
  }
  oval(feathers, coverts, 0.39, 0.09, 0.035, 0.51, 0.125, 0.1).rotation.z = 0.14;
  for (let i = 0; i < 5; i++) {
    plumage(feathers, coverts, 0.17 - i * 0.033, 0.1, 0.085, 0.76 - 0.087 * i, 0.48, 0.13 - i * 0.19);
  }
  return joint;
}

function cloakModel() {
  const hinge = new THREE.Group();
  hinge.position.set(0, 0.35, -0.13);
  const shell = new THREE.Group();
  hinge.add(shell);
  oval(shell, cloakFabric, 0, -0.41, -0.09, 0.37, 0.57, 0.23);
  for (const side of [-1, 1]) {
    const fold = oval(shell, cloakFabric, side * 0.23, -0.44, 0.02, 0.175, 0.48, 0.215);
    fold.rotation.z = side * 0.16;
    oval(shell, cloakInner, side * 0.17, -0.65, -0.055, 0.19, 0.29, 0.21);
    oval(shell, cloakFabric, side * 0.2, -0.58, 0.04, 0.19, 0.32, 0.18);
  }
  oval(shell, cloakInner, 0, -0.04, -0.09, 0.315, 0.19, 0.22);
  oval(shell, cloakFabric, 0, 0.015, -0.12, 0.28, 0.16, 0.23);
  return hinge;
}

export class RoroView {
  readonly root = new THREE.Group();
  private pitch = new THREE.Group();
  private pose = new THREE.Group();
  private cloak = cloakModel();
  private wings = [-1, 1].map(shoulderWing);
  private arms = new THREE.Group();
  private legs = [-1, 1].map(side => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.13, -0.19, 0.02);
    oval(leg, shorts, 0, -0.1, 0, 0.105, 0.15, 0.13);
    oval(leg, skin, 0, -0.3, 0, 0.067, 0.165, 0.069);
    oval(leg, linen, 0, -0.46, 0, 0.077, 0.058, 0.08);
    oval(leg, leather, 0, -0.55, 0.015, 0.083, 0.115, 0.093);
    oval(leg, leather, 0, -0.62, 0.06, 0.095, 0.053, 0.13);
    return leg;
  });
  private clock = 0;
  private capeAngle = 0;
  private yaw = 0;
  private glidePitchOffset = 0;
  private wasGliding = false;

  constructor(p: Parameters) {
    this.root.scale.set(p.bodyWidth / 0.8 * look.roroScale, p.bodyHeight / 1.8 * look.roroScale, look.roroScale);
    this.root.add(this.pitch);
    this.pitch.add(this.pose);
    this.pose.add(this.cloak, ...this.wings, this.arms, ...this.legs);
    oval(this.pose, linen, 0, 0.07, 0.02, 0.22, 0.29, 0.14);
    oval(this.pose, leather, 0, -0.17, 0.04, 0.22, 0.07, 0.15);
    oval(this.pose, trim, 0.01, -0.17, 0.184, 0.07, 0.038, 0.023);
    oval(this.pose, seams, 0.125, 0.10, 0.143, 0.028, 0.22, 0.025).rotation.z = -0.32;
    oval(this.pose, seams, -0.125, 0.10, 0.143, 0.028, 0.22, 0.025).rotation.z = 0.32;
    oval(this.pose, trim, 0, 0.28, 0.177, 0.04, 0.047, 0.021);
    oval(this.pose, hair, 0, 0.49, -0.03, 0.282, 0.303, 0.24);
    oval(this.pose, skin, 0, 0.525, 0.073, 0.218, 0.228, 0.198);
    oval(this.pose, skin, 0, 0.49, 0.25, 0.042, 0.04, 0.03);
    for (const side of [-1, 1]) {
      oval(this.pose, hair, side * 0.186, 0.57, 0.134, 0.075, 0.163, 0.089).rotation.z = side * -0.29;
      oval(this.pose, hair, side * 0.1, 0.65, 0.19, 0.10, 0.067, 0.075).rotation.z = side * 0.31;
      oval(this.pose, eye, side * 0.093, 0.531, 0.247, 0.024, 0.03, 0.015);
      oval(this.pose, leather, side * 0.235, 0.574, 0, 0.07, 0.147, 0.116);
      oval(this.arms, linen, side * 0.258, 0.17, 0.065, 0.079, 0.134, 0.085);
      oval(this.arms, skin, side * 0.284, -0.01, 0.085, 0.062, 0.123, 0.065);
      oval(this.pose, leather, side * 0.224, -0.14, 0.039, 0.106, 0.119, 0.123);
    }
    oval(this.pose, leather, 0, 0.725, -0.007, 0.277, 0.192, 0.246);
    oval(this.pose, seams, 0, 0.705, 0.038, 0.293, 0.05, 0.248);
    for (const side of [-1, 1]) {
      oval(this.pose, trim, side * 0.11, 0.736, 0.214, 0.096, 0.079, 0.052);
      oval(this.pose, lens, side * 0.11, 0.737, 0.252, 0.071, 0.056, 0.027);
    }
  }

  draw(s: State, combat: CombatState, p: Parameters, dt: number) {
    this.root.position.set(s.x, s.y, 0);
    this.clock += dt;
    const speed = Math.hypot(s.vx, s.vy);
    const wind = clamp(speed / p.cameraSpeedForMaxView, 0, 1);
    const flight = s.mode === 'glide' || s.mode === 'folding' || combat.phase !== 'idle';
    const falling = s.mode === 'fall' || s.mode === 'stun';
    const walking = s.grounded ? Math.sin(this.clock * 11) * Math.min(0.6, Math.abs(s.vx) * 0.13) : 0;
    const flap = s.flapHoldRemaining > 0 || combat.ramRemaining > 0;
    const gliding = s.mode === 'glide' && combat.phase === 'idle';
    const pitchTarget = flight ? s.heading - Math.PI / 2 :
      falling ? -s.facing * clamp(-s.vy / 18, 0, 0.75) :
        -Math.sign(s.vx) * clamp(Math.abs(s.vx) / p.baseSpeed, 0, 1) * 0.18;
    // 空中の機首・速度はすぐに進行方向へ。離床時の見た目だけ地上姿勢から補間する。
    if (gliding && !this.wasGliding && s.lastAction === '足場から滑空') {
      this.glidePitchOffset = wrapAngle(this.pitch.rotation.z - pitchTarget);
    }
    this.glidePitchOffset = gliding ? this.glidePitchOffset * Math.exp(-16 * dt) : 0;
    this.pitch.rotation.z = pitchTarget + this.glidePitchOffset;
    this.wasGliding = gliding;
    const yawTarget = flight ? s.facing * 0.28 : s.facing * 0.65;
    const blend = 1 - Math.exp(-11 * dt);
    this.yaw += (yawTarget - this.yaw) * blend;
    this.pose.rotation.y = this.yaw;
    this.arms.visible = !flight && s.wing < 0.3;
    this.wings.forEach((wing, index) => {
      const side = index === 0 ? -1 : 1;
      const flutter = Math.sin(this.clock * (flap ? 20 : 5)) * (flap ? 0.58 : 0.07);
      wing.visible = s.wing > 0.02 || flight;
      wing.scale.setScalar(look.wingScale * (0.28 + 0.72 * s.wing));
      wing.rotation.y = side * (flutter + (1 - s.wing) * 1.08);
      wing.rotation.z = side * (-0.18 + wind * -0.43 + (1 - s.wing) * -0.65);
      this.legs[index].rotation.x = side * walking + (flight ? 0.18 + wind * 0.22 : 0);
      this.legs[index].rotation.z = side * (falling ? 0.26 : 0.04);
    });
    const cloakTarget = (flight ? 0.48 * wind : 0.18 * wind) + (falling ? 0.58 : 0);
    this.capeAngle += (cloakTarget - this.capeAngle) * blend;
    this.cloak.rotation.x = this.capeAngle;
    this.cloak.rotation.z = Math.sin(this.clock * (4 + 5 * wind)) * look.cloakFlutter * (wind + (falling ? 0.18 : 0));
    this.cloak.scale.set(look.cloakScale * (flight ? 0.88 : 1), look.cloakScale * (1 + wind * 0.22), look.cloakScale);
    cloakFabric.emissive.setHex(s.stun > 0 ? 0x432330 : 0);
  }
}
