import test from 'node:test';
import assert from 'node:assert/strict';
import { COMBAT } from '../src/config/combat.ts';
import { PARAMETERS } from '../src/config/parameters.ts';
import { createCombat, createGate, damageGate, stepCombat } from '../src/simulation/combat.ts';
import { lanceShape, lanceContact, ellipseContact } from '../src/simulation/attackGeometry.ts';
import { createState, IDLE, step } from '../src/simulation/world.ts';
const p={...PARAMETERS};
const dt=p.fixedStep;
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
const input={...IDLE,wings:true};
function flight() {
  const s=createState(p);
  Object.assign(s,{x:250,y:20,vx:30,vy:4,heading:0,grounded:false,mode:'glide',wing:1});
  return s;
}
function config() {return {...COMBAT,ram:{...COMBAT.ram},lance:{...COMBAT.lance},gate:{...COMBAT.gate}};}
test('非戦闘時の移動・資源は既存stepと一致する',()=>{
  const a=flight(),b=flight(),c=createCombat(p);c.gate.open=true;
  for(let n=0;n<250;n++) {
    const i={...input,x:n<70?1:-1,y:0,action:n===10 || n===90,actionHeld:n>=10&&n<40};
    step(a,i,dt,p);stepCombat(b,c,i,dt,p);
    assert.deepEqual(b,a);
  }
});
test('羽ばたき成立だけ体当たりを開始し、スタミナ・待ち時間・加速を変更しない',()=>{
  const a=flight(),b=flight(),c=createCombat(p);
  const i={...input,x:1,action:true};
  step(a,i,dt,p);stepCombat(b,c,i,dt,p);
  assert.deepEqual(b,a);near(c.ramRemaining,COMBAT.ram.duration);
  const serial=b.flapSerial;
  stepCombat(b,c,{...input,x:1,action:true},dt,p);
  assert.equal(b.flapSerial,serial);assert.ok(c.ramRemaining<COMBAT.ram.duration);
});
test('緊急反転と不成立羽ばたきから体当たりを生成しない',()=>{
  const s=flight(),c=createCombat(p);
  stepCombat(s,c,{...input,x:-1,action:true},dt,p);
  near(c.ramRemaining,0);assert.equal(s.lastAction,'緊急反転');
  s.stamina=0;stepCombat(s,c,{...input,action:true},dt,p);near(c.ramRemaining,0);
});
test('楕円は機首に合わせて回転し、翼を含めない',()=>{
  const r={x:0,y:0.95,width:0.1,height:0.1};
  assert.equal(ellipseContact(0,0,Math.PI/2,0.48,1.08,r),true);
  assert.equal(ellipseContact(0,0,0,0.48,1.08,r),false);
});
test('1回の体当たりから門へのダメージは一度だけ',()=>{
  const s=flight(),c=createCombat(p);c.gate.x=s.x+0.7;c.gate.y=s.y;
  stepCombat(s,c,{...input,x:1,action:true},dt,p);
  near(c.gate.hp,90);const stamina=s.stamina;
  for(let j=0;j<5;j++) stepCombat(s,c,input,dt,p);
  near(c.gate.hp,90);assert.ok(s.stamina>=stamina);assert.equal(c.gate.attack,'体当たり');
});
test('ランスは発動時速度と姿勢を保存し、溜め中は照準・重力を固定、発射時の全速度を0にする',()=>{
  const s=flight(),c=createCombat(p),before={x:s.vx,y:s.vy},stamina=s.stamina;
  stepCombat(s,c,{...input,lance:true},dt,p);
  assert.deepEqual(c.savedVelocity,before);near(c.savedHeading,0);near(s.stamina,stamina);
  assert.equal(COMBAT.lance.staminaCost,0);
  for(let j=0;j<100 && c.phase==='charge';j++) {
    stepCombat(s,c,{...input,x:-1,y:1},dt,p);near(s.heading,0);
  }
  assert.equal(c.phase,'shot');near(s.vx,0);near(s.vy,0);
  assert.ok(c.shot);const shape=structuredClone(c.shot);
  while(c.phase==='shot') stepCombat(s,c,input,dt,p);
  near(s.vx,-COMBAT.lance.recoilX);near(s.vy,COMBAT.lance.recoilY);
  assert.deepEqual(c.shot,shape);
  while(c.phase!=='idle') stepCombat(s,c,input,dt,p);
});
test('反動は入力速度によらず固定で、左右の機首に対して後方・上向き',()=>{
  for(const [speed,heading] of [[12,0],[75,0],[45,Math.PI],[30,Math.PI/2]]) {
    const s=flight(),c=createCombat(p);s.vx=Math.cos(heading)*speed;s.vy=Math.sin(heading)*speed;s.heading=heading;
    stepCombat(s,c,{...input,lance:true},dt,p);
    for(let j=0;j<100 && c.phase!=='recoil';j++) stepCombat(s,c,input,dt,p);
    assert.equal(c.phase,'recoil');near(Math.abs(s.vx),COMBAT.lance.recoilX);near(s.vy,COMBAT.lance.recoilY);
    if(Math.abs(Math.cos(heading))>1e-6) assert.equal(Math.sign(s.vx),-Math.sign(Math.cos(heading)));
  }
});
test('速度不足・スタミナ不足・独立待ち時間・スタン中は発動不可',()=>{
  for(const failure of ['speed','stamina','cooldown','stun']) {
    const s=flight(),c=createCombat(p),conf=config();conf.lance.staminaCost=30;
    if(failure==='speed') {s.vx=1;s.vy=0;}
    if(failure==='stamina') s.stamina=29;
    if(failure==='cooldown') c.cooldown=1;
    if(failure==='stun') s.stun=1;
    stepCombat(s,c,{...input,lance:true},dt,p,conf);assert.equal(c.phase,'idle');assert.equal(c.shot,null);
  }
});
test('羽ばたきの待ち時間とランスの待ち時間は独立、同時入力と継続中は既存動作優先',()=>{
  const s=flight(),c=createCombat(p);s.cooldown=1;
  stepCombat(s,c,{...input,lance:true},dt,p);assert.equal(c.phase,'charge');
  const t=flight(),d=createCombat(p);
  stepCombat(t,d,{...input,x:1,lance:true,action:true,actionHeld:true},dt,p);
  assert.equal(d.phase,'idle');assert.equal(t.lastAction,'羽ばたき');
  stepCombat(t,d,{...input,lance:true,actionHeld:true},dt,p);assert.equal(d.phase,'idle');
});
test('三角形は対象中心が範囲外でも表面交差を検出する',()=>{
  const shape=lanceShape(0,0,0,2,COMBAT.lance);
  const hit=lanceContact(shape,{x:3,y:2,width:0.2,height:4});
  assert.ok(hit);assert.equal(hit.critical,false);assert.ok(hit.point.y<=1);
  assert.equal(lanceContact(shape,{x:8,y:0,width:1,height:1}),null);
});
test('表面接触は底辺から頂点へ倍率増加。完全内包では対象中心を使わない',()=>{
  const shape=lanceShape(0,0,0,2,COMBAT.lance);
  const a=lanceContact(shape,{x:1.3,y:0,width:0.1,height:0.1});
  const b=lanceContact(shape,{x:3,y:0,width:0.1,height:0.1});
  assert.ok(a && b);assert.ok(a.progress<b.progress);near(a.point.x,1.35);
  // 三角形も円も外周に届かない巨大な対象では、内部中心への命中にしない。
  assert.equal(lanceContact(shape,{x:0,y:0,width:100,height:100}),null);
});
test('頂点より遠い表面がクリティカル円に接触すればクリティカル',()=>{
  const shape=lanceShape(0,0,0,2,COMBAT.lance);
  const hit=lanceContact(shape,{x:5.3,y:0,width:0.1,height:1});
  assert.ok(hit);assert.equal(hit.critical,true);assert.ok(hit.point.x>shape.tip.x);
  assert.equal(lanceContact(shape,{x:5.6,y:0,width:0.1,height:1}),null);
});
test('上下左向きでも同じ形状・表面判定を適用',()=>{
  for(const heading of [Math.PI/2,Math.PI,-Math.PI/2]) {
    const shape=lanceShape(0,0,heading,2,COMBAT.lance);
    const hit=lanceContact(shape,{x:shape.tip.x,y:shape.tip.y,width:0.1,height:0.1});
    assert.ok(hit?.critical);
  }
});
test('ランスの命中威力は保存速度から計算され、多重フレームで増えない',()=>{
  const s=flight(),c=createCombat(p),conf=config();conf.lance.brakeTime=0;conf.lance.chargeTime=0;
  s.vx=30;s.vy=0;c.gate.x=s.x+p.bodyHeight*(conf.lance.baseOffsetH+conf.lance.rangeH)+0.2;c.gate.y=s.y;
  stepCombat(s,c,{...input,lance:true},dt,p,conf);
  near(s.vx,0);near(c.gate.damage,60);near(c.gate.hp,40);assert.equal(c.gate.critical,true);
  for(let n=0;n<20;n++) stepCombat(s,c,input,dt,p,conf);
  near(c.gate.hp,40);
});
test('門への非攻撃衝突は通過せず、通常のスタンを適用して溜めを中断する',()=>{
  const s=flight(),c=createCombat(p),conf=config();conf.lance.brakeTime=0.5;conf.lance.chargeTime=1;
  s.x=c.gate.x-1;s.y=c.gate.y;s.vx=80;s.vy=0;
  stepCombat(s,c,{...input,lance:true},dt,p,conf);
  assert.ok(s.x<=c.gate.x-c.gate.width/2-p.bodyWidth/2);assert.ok(s.stun>0);assert.equal(c.phase,'idle');
  assert.equal(c.shot,null);near(c.gate.hp,100);
});
test('部屋の壁でスタンすると溜めを中断し、通常のスタン処理へ戻る',()=>{
  const s=flight(),c=createCombat(p);s.x=p.roomWidth-p.bodyWidth/2-0.1;s.vx=80;s.vy=0;
  stepCombat(s,c,{...input,lance:true},dt,p);
  assert.equal(c.phase,'idle');assert.ok(s.stun>0);
  const stun=s.stun;stepCombat(s,c,input,dt,p);assert.ok(s.stun<stun);
});
test('一撃閾値方式・HP0の開放と復元を切り替え可能',()=>{
  const conf=config();conf.gate.mode='threshold';const g=createGate(p,conf);
  damageGate(g,49,'ランス',false,conf);near(g.hp,100);assert.equal(g.open,false);
  damageGate(g,50,'ランス',true,conf);assert.equal(g.open,true);near(g.hp,0);
  near(createGate(p,conf).hp,100);
  const s=flight(),c=createCombat(p,conf);c.gate=g;conf.gate.autoRestoreTime=dt;
  stepCombat(s,c,input,dt,p,conf);assert.equal(c.gate.open,false);near(c.gate.hp,100);
});
test('門の上面に着地し、静止していても接地を維持する',()=>{
  const s=flight(),c=createCombat(p);s.x=c.gate.x;s.y=c.gate.y+c.gate.height/2+p.bodyHeight/2+0.01;
  s.vx=0;s.vy=-5;s.mode='fall';
  for(let n=0;n<20;n++) stepCombat(s,c,IDLE,dt,p);
  assert.equal(s.grounded,true);near(s.y,c.gate.y+c.gate.height/2+p.bodyHeight/2);
});
