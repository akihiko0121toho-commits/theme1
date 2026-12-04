import * as THREE from 'three';
import { FACTORY_LAYOUT as layout, PLAYTEST_COMBAT } from '../config/playtest.ts';
import type { FactoryActivity } from '../simulation/factory.ts';
import type { Gate } from '../simulation/combat.ts';

const cube = new THREE.BoxGeometry();
const steel = new THREE.MeshStandardMaterial({ color: 0x26363c, roughness: 0.7 });
const brass = new THREE.MeshStandardMaterial({ color: 0xde9e45, roughness: 0.55 });
const paint = (color: number) => new THREE.MeshBasicMaterial({ color });

function box(parent: THREE.Object3D, material: THREE.Material, x: number, y: number, z: number,
  w: number, h: number, d: number) {
  const part = new THREE.Mesh(cube, material);
  part.position.set(x, y, z);
  part.scale.set(w, h, d);
  parent.add(part);
  return part;
}

export class FactoryEquipmentView {
  private rail = new THREE.Group();
  private lift = new THREE.Group();
  private gate = new THREE.Group();
  private gateFace = new THREE.Group();
  private railLight = paint(0x4cd5d8);
  private launchLight = paint(0xffc16b);
  private gateLight = paint(0xffb755);
  private railPulse: THREE.Mesh;
  private rings: { lamp: THREE.MeshBasicMaterial; pulse: THREE.Group }[] = [];
  private debris = new THREE.Group();
  private particles: THREE.Mesh[] = [];
  private lastGate: Gate | undefined;
  private lastHp = 0;
  private hitTime = 1;
  private breakTime = 1;

  constructor(scene: THREE.Scene) {
    scene.add(this.rail, this.lift, this.gate, this.debris);
    this.rail.position.x = layout.rail.x;
    box(this.rail, steel, 0, 0.065, 0.2, layout.rail.width, 0.13, 2.3);
    for (const z of [-0.65, 1.1]) box(this.rail, this.railLight, 0, 0.14, z, layout.rail.width, 0.07, 0.14);
    for (let x = -layout.rail.width / 2 + 1; x < layout.rail.width / 2; x += 2) {
      box(this.rail, brass, x, 0.16, 0.3, 0.26, 0.08, 1.2);
    }
    this.railPulse = box(this.rail, paint(0xd9ffff), 0, 0.2, 0.25, 0.75, 0.16, 1.8);

    this.lift.position.x = layout.catapult.x;
    box(this.lift, steel, 0, 0.07, 0.1, layout.catapult.width, 0.14, 2.6);
    for (const x of [-2, 0, 2]) {
      for (const side of [-1, 1]) {
        const stripe = box(this.lift, this.launchLight, x + side * 0.27, 0.18, 1.18, 0.65, 0.17, 0.13);
        stripe.rotation.z = side * -0.55;
      }
    }
    box(this.lift, brass, 0, 0.08, 1.5, layout.catapult.width, 0.16, 0.15);

    for (const ring of layout.rings) {
      const frame = new THREE.Group();
      frame.position.set(ring.x, ring.y, -0.2);
      frame.rotation.y = 0.45;
      scene.add(frame);
      const lamp = paint(0x7de4df);
      const torus = new THREE.Mesh(new THREE.TorusGeometry(ring.radius, 0.19, 6, 32), steel);
      frame.add(torus);
      const bright = new THREE.Mesh(new THREE.TorusGeometry(ring.radius, 0.067, 5, 32), lamp);
      bright.position.z = 0.2;
      frame.add(bright);
      for (const angle of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) {
        const bracket = box(frame, brass, Math.cos(angle) * ring.radius, Math.sin(angle) * ring.radius,
          0, 0.47, 0.38, 0.54);
        bracket.rotation.z = angle;
      }
      const pulse = new THREE.Group();
      box(pulse, paint(0xffffff), ring.radius, 0, 0.25, 0.5, 0.24, 0.22);
      frame.add(pulse);
      this.rings.push({ lamp, pulse });
    }

    this.gate.add(this.gateFace);
    const { width, height, depth } = PLAYTEST_COMBAT.gate;
    box(this.gateFace, steel, 0, 0, 0, width, height, depth);
    for (const side of [-1, 1]) {
      box(this.gateFace, brass, side * width * 0.42, 0, depth / 2, 0.12, height, 0.1);
      box(this.gateFace, this.gateLight, 0, side * height * 0.45, depth / 2 + 0.02, width, 0.13, 0.12);
    }
    for (const y of [-1.4, 0, 1.4]) box(this.gateFace, brass, 0, y, depth / 2 + 0.02, width * 0.8, 0.22, 0.1);
    for (let i = 0; i < 12; i++) {
      this.particles.push(box(this.debris, i < 5 ? brass : this.gateLight, 0, 0, 0, 1, 1, 1));
    }
  }

  draw(activity: FactoryActivity, gate: Gate, dt: number) {
    this.railLight.color.setHex(activity.rail > 0 ? 0xb7ffff : 0x4cd5d8);
    this.railPulse.visible = activity.rail > 0;
    this.railPulse.position.x = (0.5 - activity.rail / 0.55) * (layout.rail.width - 1);
    this.launchLight.color.setHex(activity.catapult > 0 ? 0xfff4c2 : 0xffc16b);
    const liftPulse = Math.sin(Math.PI * activity.catapult / 0.6);
    this.lift.position.y = liftPulse * 0.22;
    for (const [index, ring] of this.rings.entries()) {
      const active = activity.rings[index];
      ring.lamp.color.setHex(active > 0 ? 0xffdc84 : 0x7de4df);
      ring.pulse.visible = active > 0;
      ring.pulse.rotation.z = (1 - active / 0.75) * Math.PI * 2;
    }

    if (gate !== this.lastGate) {
      this.hitTime = this.breakTime = 1;
    } else if (gate.hp < this.lastHp) {
      this.hitTime = 0;
      if (gate.open) this.breakTime = 0;
    }
    this.lastGate = gate;
    this.lastHp = gate.hp;
    this.hitTime += dt;
    this.breakTime += dt;
    this.gate.position.set(gate.x, gate.y, 0);
    this.gateFace.visible = !gate.open;
    this.gateLight.color.setHex(this.hitTime < 0.14 ? 0xfff8db : 0xffb755);
    this.gateFace.position.z = this.hitTime < 0.14 ? Math.sin(this.hitTime * 110) * 0.16 : 0;
    const t = this.breakTime;
    this.debris.visible = t < 0.75;
    this.debris.position.set(gate.x, gate.y, 0.7);
    if (this.debris.visible) this.particles.forEach((piece, index) => {
      const angle = index * 2.4;
      const speed = index < 5 ? 5 : 10;
      piece.position.set(Math.cos(angle) * t * speed, Math.sin(angle) * t * speed - 11 * t * t, Math.sin(angle) * t * 2);
      piece.rotation.z = angle + t * (index + 3);
      const scale = Math.max(0, 1 - t / 0.75);
      piece.scale.setScalar(scale * (index < 5 ? 0.52 : 0.19));
    });
  }
}
