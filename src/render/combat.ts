import * as THREE from 'three';
import { COMBAT } from '../config/combat.ts';
import type { Parameters } from '../config/parameters.ts';
import type { CombatState } from '../simulation/combat.ts';
import type { State } from '../simulation/world.ts';
import type { LanceShape } from '../simulation/attackGeometry.ts';

export class CombatView {
  private gate = new THREE.Mesh(new THREE.BoxGeometry(COMBAT.gate.width,COMBAT.gate.height,COMBAT.gate.depth),
    new THREE.MeshStandardMaterial({color:0xcb70df,transparent:true}));
  private triangle = new THREE.Mesh(new THREE.BufferGeometry(),new THREE.MeshBasicMaterial({
    vertexColors:true,transparent:true,opacity:COMBAT.lance.opacity,side:THREE.DoubleSide,depthWrite:false}));
  private critical: THREE.LineLoop;
  private ram: THREE.LineLoop;
  private label=document.createElement('div');
  constructor(scene: THREE.Scene,host: HTMLElement,private p: Parameters,private factory = false) {
    const circle=new THREE.BufferGeometry().setFromPoints(Array.from({length:96},(_,i)=>new THREE.Vector3(Math.cos(i/96*Math.PI*2),Math.sin(i/96*Math.PI*2),0)));
    this.critical=new THREE.LineLoop(circle,new THREE.LineBasicMaterial({color:0xffca55}));
    this.ram=new THREE.LineLoop(circle,new THREE.LineBasicMaterial({color:0x75ffca}));
    this.triangle.geometry.setAttribute('position',new THREE.Float32BufferAttribute(new Float32Array(9),3));
    this.triangle.geometry.setAttribute('color',new THREE.Float32BufferAttribute([0.1,0.6,0.9,0.1,0.6,0.9,1,0.7,0.15],3));
    this.triangle.frustumCulled=false;
    scene.add(this.gate,this.triangle,this.critical,this.ram);
    this.label.className='gate-label';host.append(this.label);
    this.label.innerHTML='<strong class="gate-title"></strong><div class="gate-hp"></div><div class="gate-meter"><span></span></div><div class="gate-damage"></div>';
  }
  draw(s: State,c: CombatState,camera: THREE.Camera,host: HTMLElement,preview: LanceShape | null) {
    const g=c.gate;
    this.gate.position.set(g.x,g.y,0);
    this.gate.visible=!this.factory && (!g.open || !COMBAT.gate.hideDestroyed);
    this.gate.material.opacity=g.open?0.15:1;
    const shot=preview ?? (c.shotAge<COMBAT.lance.displayTime ? c.shot : null);
    this.triangle.visible=this.critical.visible=Boolean(shot);
    this.triangle.material.opacity=COMBAT.lance.opacity * (preview ? 0.5 : 1);
    if(shot) {
      const positions=this.triangle.geometry.getAttribute('position') as THREE.BufferAttribute;
      [shot.left,shot.right,shot.tip].forEach((point,i)=>positions.setXYZ(i,point.x,point.y,0.7));
      positions.needsUpdate=true;
      this.critical.position.set(shot.tip.x,shot.tip.y,0.75);this.critical.scale.setScalar(shot.radius);
    }
    this.ram.visible=!this.factory && c.ramRemaining>0;
    this.ram.position.set(s.x,s.y,0.75);
    this.ram.scale.set(this.p.bodyWidth*COMBAT.ram.size/2,this.p.bodyHeight*COMBAT.ram.size/2,1);
    this.ram.rotation.z=s.heading-Math.PI/2;
    const anchor=new THREE.Vector3(g.x,g.y+g.height/2+0.5,1).project(camera);
    this.label.hidden=Math.abs(anchor.x)>1.2 || Math.abs(anchor.y)>1.2;
    this.label.style.left=((anchor.x+1)*host.clientWidth/2)+'px';
    this.label.style.top=((1-anchor.y)*host.clientHeight/2)+'px';
    this.label.querySelector('.gate-title')!.textContent=g.open?'門：開放':this.factory?'ランス練習用の門':'検証用の門';
    this.label.querySelector('.gate-hp')!.textContent='HP '+g.hp.toFixed(1)+' / '+g.maxHp+(COMBAT.gate.mode==='threshold'?' · 一撃閾値 '+COMBAT.gate.threshold:'');
    const meter=this.label.querySelector<HTMLElement>('.gate-meter')!;meter.hidden=!COMBAT.gate.showHpGauge;
    meter.querySelector<HTMLElement>('span')!.style.width=(g.maxHp>0?g.hp/g.maxHp*100:0)+'%';
    const damage=this.label.querySelector<HTMLElement>('.gate-damage')!;
    damage.textContent=g.display>0?((g.critical && COMBAT.gate.showCritical?'CRITICAL ':'')+g.damage.toFixed(1)+' · '+g.attack):'';
    damage.classList.toggle('critical',g.critical && COMBAT.gate.showCritical);
  }
}
