import * as THREE from 'three';
import type { Parameters } from '../config/parameters.ts';
import { FACTORY_LOOK as look, FACTORY_SOLIDS } from '../config/playtest.ts';

const box = new THREE.BoxGeometry();
const cylinder = new THREE.CylinderGeometry(0.5, 0.5, 1, 16);
const up = new THREE.Vector3(0, 1, 0);
const metal = (color: number, roughness = 0.8) =>
  new THREE.MeshStandardMaterial({ color, roughness });

const palette = {
  concrete: metal(0x506171),
  rib: metal(0x293848),
  steel: metal(0x455563, 0.59),
  tank: metal(0x7a8587, 0.48),
  tankShadow: metal(0x536870),
  rust: metal(0x754e37),
  walk: metal(0xa58a52),
  hull: metal(0x4e615d),
  trim: metal(0xe0a653),
  glass: new THREE.MeshBasicMaterial({color: 0x93bed5}),
  lamp: new THREE.MeshBasicMaterial({color: look.warmLight}),
};

// 柱間でインスタンスをまとめる。長いステージでも視野外の柱間はカリングできる。
class Bay {
  private batches = new Map<THREE.Material, Map<THREE.BufferGeometry, THREE.Matrix4[]>>();
  private transform = new THREE.Object3D();

  private add(geometry: THREE.BufferGeometry, material: THREE.Material,
    x: number, y: number, z: number, w: number, h: number, d: number, direction?: THREE.Vector3) {
    const object = this.transform;
    object.position.set(x, y, z);
    object.scale.set(w, h, d);
    object.quaternion.identity();
    if (direction) object.quaternion.setFromUnitVectors(up, direction);
    object.updateMatrix();
    if (!this.batches.has(material)) this.batches.set(material, new Map());
    const batch = this.batches.get(material)!;
    if (!batch.has(geometry)) batch.set(geometry, []);
    batch.get(geometry)!.push(object.matrix.clone());
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number, material: THREE.Material) {
    this.add(box, material, x, y, z, w, h, d);
  }

  beam(a: THREE.Vector3, b: THREE.Vector3, size: number, material: THREE.Material) {
    const delta = b.clone().sub(a);
    const midpoint = a.clone().lerp(b, 0.5);
    this.add(box, material, midpoint.x, midpoint.y, midpoint.z, size, delta.length(), size, delta.normalize());
  }

  pipe(a: THREE.Vector3, b: THREE.Vector3, diameter: number, material: THREE.Material) {
    const delta = b.clone().sub(a);
    const midpoint = a.clone().lerp(b, 0.5);
    this.add(cylinder, material, midpoint.x, midpoint.y, midpoint.z, diameter, delta.length(), diameter, delta.normalize());
  }

  commit(scene: THREE.Scene) {
    for (const [material, batch] of this.batches) {
      for (const [geometry, matrices] of batch) {
        const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
        matrices.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
        mesh.computeBoundingSphere();
        scene.add(mesh);
      }
    }
  }
}

function warningStripe(bay: Bay, x: number, y: number, z: number, width: number) {
  bay.box(x, y, z, width, 0.3, 0.075, palette.rib);
  for (let offset = -width / 2 + 0.45; offset < width / 2 - 0.3; offset += 0.9) {
    bay.beam(new THREE.Vector3(x + offset - 0.13, y - 0.14, z + 0.055),
      new THREE.Vector3(x + offset + 0.13, y + 0.14, z + 0.055), 0.14, palette.trim);
  }
}

function plantMark(scene: THREE.Scene, x: number, y: number, z: number, label: string) {
  const sign = document.createElement('canvas');
  sign.width = 256;
  sign.height = 96;
  const ctx = sign.getContext('2d')!;
  ctx.fillStyle = '#d8ccab';
  ctx.fillRect(0, 0, sign.width, sign.height);
  ctx.fillStyle = '#353c38';
  ctx.fillRect(6, 6, 244, 84);
  ctx.fillStyle = '#d8ccab';
  ctx.font = 'bold 55px monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 128, 50);
  const texture = new THREE.CanvasTexture(sign);
  texture.colorSpace = THREE.SRGBColorSpace;
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(3.7, 1.39),
    new THREE.MeshBasicMaterial({map: texture}));
  panel.position.set(x, y, z);
  scene.add(panel);
}

export function buildFactory(scene: THREE.Scene, p: Parameters) {
  const {roomWidth: width, roomHeight: height} = p;
  const {backWallZ, equipmentZ, baySpacing} = look;
  scene.background = new THREE.Color(look.fogColor);
  scene.fog = new THREE.FogExp2(look.fogColor, look.fogDensity);
  scene.add(new THREE.HemisphereLight(0xd5e7fa, 0x887060, look.fillIntensity));
  const daylight = new THREE.DirectionalLight(look.daylight, look.daylightIntensity);
  daylight.position.set(-14, 28, 14);
  scene.add(daylight);
  const reflected = new THREE.DirectionalLight(look.warmLight, 0.6);
  reflected.position.set(7, -5, 10);
  scene.add(reflected);

  const shell = new Bay();
  const centerZ = (backWallZ + 3) / 2;
  // 床・天井・端壁は既存の部屋境界と一致。カメラ側は開けて飛行経路を見せる。
  shell.box(width / 2, -0.5, centerZ, width, 1, 3 - backWallZ, palette.concrete);
  shell.box(width / 2, height + 0.6, centerZ, width, 1.2, 3 - backWallZ, palette.rib);
  shell.box(width / 2, height / 2, backWallZ - 0.5, width, height, 1, palette.concrete);
  for (const x of [-0.5, width + 0.5]) {
    shell.box(x, height / 2, centerZ, 1, height, 3 - backWallZ, palette.steel);
  }
  shell.box(width / 2, -0.1, 0.8, width, 0.2, 0.25, palette.trim);
  shell.commit(scene);

  for (let start = 0; start < width; start += baySpacing) {
    const index = Math.round(start / baySpacing);
    const span = Math.min(baySpacing, width - start);
    const end = start + span;
    const mid = start + span / 2;
    const bay = new Bay();
    const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    for (const z of [backWallZ + 1, -23, equipmentZ]) {
      bay.box(start + 0.4, height / 2, z, 0.8, height, 0.9, palette.rib);
    }
    for (const y of [11, 24, 38, height - 0.7]) {
      bay.box(mid, y, -23, span, 0.48, 0.75, palette.steel);
      bay.beam(v(start, y - 6, -23), v(end, y, -23), 0.24, palette.rib);
      bay.box(mid, y, backWallZ + 0.6, span, 0.6, 0.7, palette.rib);
    }
    for (const y of [8, 20, 32, 44]) {
      bay.box(mid, y, backWallZ + 0.1, span * 0.82, 4.3, 0.11, palette.rib);
      bay.box(mid, y + 0.16, backWallZ + 0.18, span * 0.72, 3.5, 0.12, palette.glass);
      for (const fraction of [-0.24, -0.12, 0, 0.12, 0.24]) {
        bay.box(mid + span * fraction, y + 0.16, backWallZ + 0.27, 0.14, 3.5, 0.13, palette.steel);
      }
    }
    bay.box(mid, height - 0.05, -20, span * 0.63, 0.16, 12, palette.glass);
    bay.beam(v(start, height - 3.5, -35), v(start, height - 0.6, -3), 0.55, palette.steel);
    bay.box(start + 0.32, height - 1.55, -1.2, 0.65, 3.1, 5, palette.rib);

    const tankHeight = look.tankHeight * [0.95, 0.66, 1.13][index % 3];
    const diameter = Math.min(span * 0.8, look.tankWidth * (index % 3 === 1 ? 0.74 : 1));
    const tankZ = index % 3 === 1 ? -18 : equipmentZ;
    const foot = index % 3 === 2 ? 4 : 0.6;
    bay.pipe(v(mid, foot, tankZ), v(mid, foot + tankHeight, tankZ), diameter, palette.tank);
    bay.pipe(v(mid, foot + tankHeight, tankZ), v(mid, foot + tankHeight + 0.55, tankZ), diameter * 0.85, palette.tankShadow);
    for (const fraction of [0.04, 0.31, 0.63, 0.97]) {
      const y = foot + tankHeight * fraction;
      bay.pipe(v(mid, y, tankZ), v(mid, y + 0.18, tankZ), diameter + 0.24, palette.tankShadow);
    }
    for (const offset of [-1.15, 1.15]) {
      bay.pipe(v(start, 3.6 + offset, equipmentZ + 3.5), v(end, 3.6 + offset, equipmentZ + 3.5),
        look.pipeRadius * 2, offset < 0 ? palette.rust : palette.steel);
      bay.pipe(v(end - 1, 3.6 + offset, equipmentZ + 3.5), v(end - 1, 17 + offset, equipmentZ + 3.5),
        look.pipeRadius * 1.65, palette.steel);
      bay.pipe(v(end - 1, 17 + offset, equipmentZ + 3.5), v(end - 1, 17 + offset, tankZ - 3),
        look.pipeRadius * 1.65, palette.steel);
    }
    // キャットウォークと手すりは奥に配置し、正面の飛行レイヤーと区別。
    const y = index % 2 === 0 ? 9 : 13;
    const z = -5;
    bay.box(mid, y, z, span, 0.28, 2.4, palette.steel);
    for (const railY of [y + 0.54, y + 1.14]) bay.box(mid, railY, z + 1.15, span, 0.1, 0.1, palette.walk);
    for (let x = start + 0.3; x < end; x += 2.6) {
      bay.box(x, y + 0.58, z + 1.15, 0.09, 1.15, 0.1, palette.walk);
    }
    bay.box(mid, y - 0.34, z + 1, 1.32, 0.32, 0.36, palette.rib);
    bay.box(mid, y - 0.52, z + 1.05, 0.92, 0.12, 0.32, palette.lamp);
    bay.box(mid, 0.012, -1.4, span - 0.2, 0.018, 0.095, palette.walk);
    // 手前の配管と梁は床下・天井側に沿わせ、正面から飛行ルートを隠さない。
    bay.pipe(v(start, -0.47, 2.9), v(end, -0.47, 2.9), 0.42, palette.rust);
    bay.pipe(v(start + 0.5, -0.47, 2.9), v(start + 0.7, -0.47, 2.9), 0.63, palette.steel);
    bay.box(mid, height - 0.06, 2.9, span, 0.35, 0.5, palette.rib);
    bay.commit(scene);
    plantMark(scene, mid, foot + tankHeight * 0.42, tankZ + diameter / 2 + 0.07, `A-${index + 1}`);
  }

  for (const solid of FACTORY_SOLIDS) {
    const {x, y, width: w, height: h} = solid;
    const bay = new Bay();
    bay.box(x, y, -1.7, w, h, 5.5, palette.hull);
    const panels = Math.max(2, Math.round(w / 4));
    const spacing = w / panels;
    for (let panel = 0; panel < panels; panel++) {
      const px = x - w / 2 + (panel + 0.5) * spacing;
      bay.box(px, y, 1.07, spacing - 0.2, h - 1.1, 0.16, panel % 2 ? palette.tankShadow : palette.steel);
      bay.box(px, y, 1.18, 1.3, 0.18, 0.1, palette.rib);
    }
    warningStripe(bay, x, y + h / 2 - 0.18, 1.2, w);
    warningStripe(bay, x, y - h / 2 + 0.18, 1.2, w);
    bay.commit(scene);
  }
}
