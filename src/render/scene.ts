import * as THREE from 'three';
import type { Parameters } from '../config/parameters.ts';
import type { State } from '../simulation/world.ts';
import { clamp } from '../simulation/math.ts';
import { CombatView } from './combat.ts';
import type { CombatState } from '../simulation/combat.ts';
import { COMBAT } from '../config/combat.ts';
import { lanceShape } from '../simulation/attackGeometry.ts';
import { FACTORY_LOOK } from '../config/playtest.ts';
import { buildFactory } from './factory.ts';
import { RoroView } from './roro.ts';
import { FactoryEquipmentView } from './factoryEquipment.ts';
import type { FactoryActivity } from '../simulation/factory.ts';

export class FlightScene {
  private combatView: CombatView;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.OrthographicCamera | THREE.PerspectiveCamera;
  private roro: RoroView | null = null;
  private equipment: FactoryEquipmentView | null = null;
  private projected = new THREE.Vector3();
  private character = new THREE.Group();
  private pose = new THREE.Group();
  private wings = new THREE.Group();
  private bodyMaterial = new THREE.MeshStandardMaterial({ color: 0xffc55b, roughness: 0.65 });
  private wingMaterial = new THREE.MeshStandardMaterial({ color: 0x7be5ed, side: THREE.DoubleSide, roughness: 0.6 });
  private cameraWidth = 0;
  private cameraHeight = 0;
  private aspect = 1;
  private viewHeight = 0;
  private leadX = 0;
  private leadY = 0;
  private turnHoldRemaining = 0;
  private lanceCameraBlend = 0;
  private lanceOffsetX = 0;
  private lanceOffsetY = 0;
  private lanceViewHeight = 0;
  constructor(private host: HTMLElement, private p: Parameters, factory = false) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, factory ? FACTORY_LOOK.pixelRatioLimit : 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    if (factory) {
      this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, Math.max(75, FACTORY_LOOK.cameraDistance - FACTORY_LOOK.backWallZ + 24));
      this.camera.position.z = FACTORY_LOOK.cameraDistance;
      buildFactory(this.scene, p);
      this.equipment = new FactoryEquipmentView(this.scene);
      this.roro = new RoroView(p);
      this.scene.add(this.roro.root);
    } else {
      this.camera = new THREE.OrthographicCamera();
      this.camera.position.z = 60;
      this.camera.near = 0.1; this.camera.far = 150;
      this.scene.background = new THREE.Color(0x101e2b);
      this.scene.add(new THREE.HemisphereLight(0xd9f5ff, 0x344356, 2.3));
      const light = new THREE.DirectionalLight(0xffffff, 2.5);
      light.position.set(-8, 16, 20); this.scene.add(light);
      this.buildRoom();
      this.buildCharacter();
      this.scene.add(this.character);
    }
    this.combatView = new CombatView(this.scene, host, p, factory);
    // UIの折り返しやレイアウト変更でも、実際のゲーム枠へ描画サイズを合わせる。
    const resizeObserver = new ResizeObserver(() => this.resize());
    resizeObserver.observe(host);
    this.resize();
  }
  private box(w: number, h: number, d: number, x: number, y: number, z: number, material: THREE.Material, parent: THREE.Object3D) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z); parent.add(mesh); return mesh;
  }
  private buildRoom() {
    const p = this.p, z = -p.roomDepth / 2;
    const wall = new THREE.MeshStandardMaterial({ color: 0x273a49, roughness: 0.95, side: THREE.DoubleSide });
    const back = new THREE.MeshStandardMaterial({ color: 0x142738, roughness: 1 });
    this.box(p.roomWidth, p.roomHeight, 0.1, p.roomWidth / 2, p.roomHeight / 2, z - 0.1, back, this.scene);
    this.box(p.roomWidth, 0.2, p.roomDepth, p.roomWidth / 2, -0.1, 0, wall, this.scene);
    this.box(p.roomWidth, 0.2, p.roomDepth, p.roomWidth / 2, p.roomHeight + 0.1, 0, wall, this.scene);
    this.box(0.2, p.roomHeight, p.roomDepth, -0.1, p.roomHeight / 2, 0, wall, this.scene);
    this.box(0.2, p.roomHeight, p.roomDepth, p.roomWidth + 0.1, p.roomHeight / 2, 0, wall, this.scene);
    const points: number[] = [];
    const line = (a: number[], b: number[]) => points.push(...a, ...b);
    const spacing = Math.max(0.1, p.gridSpacing);
    // 背面・床・天井・両壁を同じ間隔で区切る。前面は操作視認性のため開放。
    for (let x = 0; x <= p.roomWidth; x += spacing) {
      line([x, 0, z + 0.02], [x, p.roomHeight, z + 0.02]);
      line([x, 0.02, z], [x, 0.02, -z]);
      line([x, p.roomHeight - 0.02, z], [x, p.roomHeight - 0.02, -z]);
    }
    for (let y = 0; y <= p.roomHeight; y += spacing) {
      line([0, y, z + 0.02], [p.roomWidth, y, z + 0.02]);
      line([0.02, y, z], [0.02, y, -z]);
      line([p.roomWidth - 0.02, y, z], [p.roomWidth - 0.02, y, -z]);
    }
    for (let depth = z; depth <= -z; depth += spacing) {
      line([0, 0.02, depth], [p.roomWidth, 0.02, depth]);
      line([0, p.roomHeight - 0.02, depth], [p.roomWidth, p.roomHeight - 0.02, depth]);
      line([0.02, 0, depth], [0.02, p.roomHeight, depth]);
      line([p.roomWidth - 0.02, 0, depth], [p.roomWidth - 0.02, p.roomHeight, depth]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    this.scene.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x3e6379, transparent: true, opacity: 0.6 })));
    const edges = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0,0,0), new THREE.Vector3(p.roomWidth,0,0),
      new THREE.Vector3(p.roomWidth,0,0), new THREE.Vector3(p.roomWidth,p.roomHeight,0),
      new THREE.Vector3(p.roomWidth,p.roomHeight,0), new THREE.Vector3(0,p.roomHeight,0),
      new THREE.Vector3(0,p.roomHeight,0), new THREE.Vector3(0,0,0),
    ]);
    this.scene.add(new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0x86aaba })));
  }
  private buildCharacter() {
    const body = this.bodyMaterial, p = this.p;
    // ローカル+Yが頭側。飛行時はこの軸を機首角へ向ける。
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.23, 16, 12), body);
    head.position.y = 0.63; this.pose.add(head);
    this.box(0.42, 0.65, 0.34, 0, 0.1, 0, body, this.pose);
    this.box(0.13, 0.52, 0.18, -0.12, -0.48, 0, body, this.pose);
    this.box(0.13, 0.52, 0.18, 0.12, -0.48, 0, body, this.pose);
    this.box(0.12, 0.55, 0.16, -0.29, 0.08, 0, body, this.pose);
    this.box(0.12, 0.55, 0.16, 0.29, 0.08, 0, body, this.pose);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.32, 4), new THREE.MeshStandardMaterial({ color: 0xff634c }));
    tip.position.set(0, 0.96, 0.05); this.pose.add(tip);
    this.box(0.18, 0.09, 0.06, 0, 0.65, 0.23, new THREE.MeshBasicMaterial({ color: 0x152331 }), this.pose);
    for (const sign of [-1, 1]) {
      const wing = this.box(0.95, 0.24, 0.14, sign * 0.7, 0.24, -0.08, this.wingMaterial, this.wings);
      wing.rotation.z = sign * -0.2;
    }
    this.pose.add(this.wings);
    this.character.add(this.pose);
    this.character.scale.set(p.bodyWidth / 0.8, p.bodyHeight / 1.8, 1);
  }
  resize() {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h);
    this.aspect = w / h;
    this.updateProjection();
  }
  private get baseViewHeight() {
    return this.p.cameraViewHeight / Math.max(0.1, this.p.cameraZoom);
  }
  resetCamera() {
    this.viewHeight = this.baseViewHeight;
    this.leadX = 0;
    this.leadY = 0;
    this.turnHoldRemaining = 0;
    this.lanceCameraBlend = 0;
    this.lanceOffsetX = 0;
    this.lanceOffsetY = 0;
    this.lanceViewHeight = 0;
  }
  onAirTurn(turn: NonNullable<State['lastAirTurn']>) {
    if (!this.p.cameraFollow) return;
    if (turn.reverse || (
      Math.min(turn.beforeSpeed, turn.afterSpeed) >= this.p.cameraSharpTurnMinSpeed &&
      turn.angleDegrees >= this.p.cameraSharpTurnDegrees
    )) {
      this.turnHoldRemaining = this.p.cameraTurnHoldTime;
    }
  }
  private updateProjection(viewHeight = this.viewHeight || this.baseViewHeight) {
    const minimum = this.p.bodyHeight + this.p.cameraPadding * 2;
    let height = Math.max(minimum, minimum / this.aspect, viewHeight);
    if (!this.p.cameraFollow) {
      height = Math.max(height, this.p.roomHeight + this.p.cameraPadding * 2, (this.p.roomWidth + this.p.cameraPadding * 2) / this.aspect);
    }
    const width = height * this.aspect;
    if (height === this.cameraHeight && width === this.cameraWidth) return;
    this.cameraHeight = height;
    this.cameraWidth = width;
    if (this.camera instanceof THREE.PerspectiveCamera) {
      // 正投影と同じXY範囲。奥行きによる見かけの縮小だけを試遊版に追加する。
      this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(height / (2 * this.camera.position.z)));
      this.camera.aspect = this.aspect;
    } else {
      this.camera.left = -this.cameraWidth / 2; this.camera.right = this.cameraWidth / 2;
      this.camera.top = this.cameraHeight / 2; this.camera.bottom = -this.cameraHeight / 2;
    }
    this.camera.updateProjectionMatrix();
  }
  draw(s: State, combat: CombatState, dt: number, activity?: FactoryActivity) {
    if (this.roro) {
      this.roro.draw(s, combat, this.p, dt);
    } else {
      this.character.position.set(s.x, s.y, 0);
      this.bodyMaterial.color.setHex(s.stun > 0 ? 0xe574f1 : 0xffc55b);
      this.wings.scale.x = Math.max(0.1, s.wing);
      this.wings.visible = s.wing > 0.01;
      this.pose.rotation.z = combat.phase !== 'idle' || s.mode === 'glide' || s.mode === 'folding' ? s.heading - Math.PI / 2 : 0;
    }
    if (this.p.cameraFollow) {
      const speed = Math.hypot(s.vx, s.vy);
      const ratio = clamp(speed / this.p.cameraSpeedForMaxView, 0, 1);
      const targetHeight = this.baseViewHeight + (this.p.cameraMaxViewHeight - this.baseViewHeight) * ratio;
      const leadTime = speed > 0 ? Math.min(this.p.cameraLookAheadTime, this.p.cameraMaxLookAhead / speed) : 0;
      const zoomBlend = 1 - Math.exp(-this.p.cameraZoomResponse * dt);
      this.viewHeight += (targetHeight - this.viewHeight) * zoomBlend;
      const heldTime = Math.min(dt, this.turnHoldRemaining);
      this.turnHoldRemaining -= heldTime;
      this.blendLead(s.vx * leadTime * this.p.cameraTurnLeadScale, s.vy * leadTime * this.p.cameraTurnLeadScale, heldTime);
      this.blendLead(s.vx * leadTime, s.vy * leadTime, dt - heldTime);
    }
    const lance = COMBAT.lance;
    const preview = combat.phase === 'charge' ? lanceShape(s.x, s.y, s.heading, this.p.bodyHeight, lance) : null;
    const lanceView = this.p.cameraFollow && combat.phase !== 'idle';
    const cameraDt = preview ? dt * lance.chargeCameraScale : dt;
    const blend = 1 - Math.exp(-lance.cameraResponse * cameraDt);
    this.lanceCameraBlend += (Number(lanceView) - this.lanceCameraBlend) * blend;
    const shape = preview ?? combat.shot;
    if (lanceView && shape) {
      const bodyRadius = this.p.bodyHeight;
      const minX = Math.min(s.x - bodyRadius, shape.left.x, shape.right.x, shape.tip.x - shape.radius);
      const maxX = Math.max(s.x + bodyRadius, shape.left.x, shape.right.x, shape.tip.x + shape.radius);
      const minY = Math.min(s.y - bodyRadius, shape.left.y, shape.right.y, shape.tip.y - shape.radius);
      const maxY = Math.max(s.y + bodyRadius, shape.left.y, shape.right.y, shape.tip.y + shape.radius);
      this.lanceOffsetX += ((minX + maxX) / 2 - s.x - this.lanceOffsetX) * blend;
      this.lanceOffsetY += ((minY + maxY) / 2 - s.y - this.lanceOffsetY) * blend;
      this.lanceViewHeight = Math.max(lance.cameraViewHeight, maxY - minY + 4, (maxX - minX + 4) / this.aspect);
    }
    const normalHeight = this.viewHeight || this.baseViewHeight;
    this.updateProjection(normalHeight + (this.lanceViewHeight - normalHeight) * this.lanceCameraBlend);
    const safeLead = (lead: number, extent: number) => {
      const limit = Math.max(0, (extent - this.p.bodyHeight) / 2 - this.p.cameraPadding);
      return clamp(lead, -limit, limit);
    };
    const center = (value: number, size: number, extent: number) =>
      !this.p.cameraFollow || extent >= size + this.p.cameraPadding * 2 ? size / 2 : clamp(value, extent / 2 - this.p.cameraPadding, size - extent / 2 + this.p.cameraPadding);
    const leadX = this.leadX + (this.lanceOffsetX - this.leadX) * this.lanceCameraBlend;
    const leadY = this.leadY + (this.lanceOffsetY - this.leadY) * this.lanceCameraBlend;
    this.camera.position.x = center(s.x + safeLead(leadX, this.cameraWidth), this.p.roomWidth, this.cameraWidth);
    this.camera.position.y = center(s.y + safeLead(leadY, this.cameraHeight), this.p.roomHeight, this.cameraHeight);
    this.camera.updateMatrixWorld();
    if (activity) this.equipment?.draw(activity, combat.gate, dt);
    this.combatView.draw(s,combat,this.camera,this.host,preview);
    this.renderer.render(this.scene, this.camera);
  }

  screenPoint(x: number, y: number) {
    this.projected.set(x, y, 0).project(this.camera);
    return {
      x: (this.projected.x + 1) * this.host.clientWidth / 2,
      y: (1 - this.projected.y) * this.host.clientHeight / 2,
    };
  }

  private blendLead(x: number, y: number, dt: number) {
    const blend = 1 - Math.exp(-this.p.cameraLookAheadResponse * dt);
    this.leadX += (x - this.leadX) * blend;
    this.leadY += (y - this.leadY) * blend;
  }
}
