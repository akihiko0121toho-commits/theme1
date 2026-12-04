import { COMBAT, type CombatConfig } from '../config/combat.ts';
import { PARAMETERS, type Parameters } from '../config/parameters.ts';
import { consumeFlapExcess, finishFlap, IDLE, resolveCollisions, step, type Input, type State } from './world.ts';
import { ellipseContact, lanceContact, lanceShape, type LanceShape, type Point, type Rect } from './attackGeometry.ts';
import { approach, clamp, wrapAngle } from './math.ts';

export type Gate = Rect & { hp: number; maxHp: number; damage: number; attack: string; critical: boolean; display: number; destroyedTime: number; open: boolean };
export type CombatState = {
  gate: Gate; ramRemaining: number; ramHit: boolean; cooldown: number;
  phase: 'idle' | 'charge' | 'shot' | 'recoil'; elapsed: number;
  savedVelocity: Point; savedHeading: number; shot: LanceShape | null;
  aimOffset: number;
  lanceSource: NonNullable<Input['lanceSource']>;
  shotAge: number; shotHit: boolean; message: string;
};
const NO_TERRAIN: readonly Rect[] = [];
export function createGate(p: Parameters = PARAMETERS, c: CombatConfig = COMBAT): Gate {
  return { x: p.roomWidth*0.25+c.gate.offsetX, y:c.gate.y, width:c.gate.width,height:c.gate.height,
    hp:c.gate.maxHp,maxHp:c.gate.maxHp,damage:0,attack:'—',critical:false,display:0,destroyedTime:0,open:false };
}
export function createCombat(p: Parameters = PARAMETERS,c: CombatConfig = COMBAT): CombatState {
  return {gate:createGate(p,c),ramRemaining:0,ramHit:false,cooldown:0,phase:'idle',elapsed:0,
    savedVelocity:{x:0,y:0},savedHeading:0,aimOffset:0,lanceSource:'keyboard',
    shot:null,shotAge:0,shotHit:false,message:'N / RB：ランス'};
}
export function damageGate(g: Gate, damage: number, attack: string, critical: boolean,c: CombatConfig) {
  if(g.open) return;
  g.damage=Math.max(0,damage); g.attack=attack; g.critical=critical; g.display=c.gate.damageDisplayTime;
  if(c.gate.mode==='hp') g.hp=Math.max(0,g.hp-g.damage);
  else if(g.damage>=c.gate.threshold) g.hp=0;
  g.open=g.hp<=0; g.destroyedTime=0;
}
// 門と設備の衝突は部屋と同じ速度・スタン処理を使用。位置補正だけ長方形へ拡張。
function collideSolid(s: State,previous: Point,g: Rect,p: Parameters,i: Input,immune: boolean,wall = '門') {
  const hx=p.bodyWidth/2,hy=p.bodyHeight/2;
  const left=g.x-g.width/2-hx,right=g.x+g.width/2+hx,bottom=g.y-g.height/2-hy,top=g.y+g.height/2+hy;
  if(previous.y>=top-1e-9 && s.y<=top+1e-9 && s.x>left && s.x<right && s.vy<=0) {
    s.y=top;
    resolveCollisions(s,p,immune,i,[{surface:'床',nx:0,ny:1}]);
    s.grounded=true;if(s.stun===0) s.mode='ground';
    return;
  }
  // 線分対拡張矩形のsweepで、最高速度・薄い門でも貫通を防ぐ。
  let enter=0,exit=1,nx=0,ny=0;
  for(const [start,delta,min,max,axis] of [[previous.x,s.x-previous.x,left,right,0],[previous.y,s.y-previous.y,bottom,top,1]]) {
    if(Math.abs(delta)<1e-12) { if(start<=min || start>=max) return; continue; }
    let a=(min-start)/delta,b=(max-start)/delta; const sign=delta>0?-1:1;
    if(a>b) [a,b]=[b,a];
    if(a>=enter) {enter=a; nx=axis===0?sign:0;ny=axis===1?sign:0;}
    exit=Math.min(exit,b);
    if(enter>exit) return;
  }
  if(exit<0 || enter>1) return;
  if(nx===0 && ny===0) {
    if(s.x<=left || s.x>=right || s.y<=bottom || s.y>=top) return;
    const options=[{d:s.x-left,nx:-1,ny:0},{d:right-s.x,nx:1,ny:0},{d:s.y-bottom,nx:0,ny:-1},{d:top-s.y,nx:0,ny:1}];
    const nearest=options.sort((a,b)=>a.d-b.d)[0]; nx=nearest.nx;ny=nearest.ny;
  }
  if(nx) s.x=nx<0?left:right;
  if(ny) s.y=ny<0?bottom:top;
  const inward=s.vx*nx+s.vy*ny;
  if(inward>=0) return;
  // 門上面も床として既存の着陸規則を適用する。
  resolveCollisions(s,p,immune,i,[{surface:ny===1?'床':ny===-1?'天井':wall,nx,ny}]);
  if(ny===1) {s.grounded=true;if(s.stun===0) s.mode='ground';}
}
function cancel(c: CombatState, message = '衝突によりランス中断') {
  c.phase = 'idle';
  c.elapsed = 0;
  c.message = message;
}

export function stepCombat(s: State,c: CombatState,i: Input,dt: number,p: Parameters=PARAMETERS,config: CombatConfig=COMBAT,
  terrain: readonly Rect[] = NO_TERRAIN) {
  const l=config.lance,g=c.gate,previous={x:s.x,y:s.y},wasStunned=s.stun>0;
  const wasGrounded = s.grounded;
  c.cooldown=Math.max(0,c.cooldown-dt); c.ramRemaining=Math.max(0,c.ramRemaining-dt);
  g.display=Math.max(0,g.display-dt);
  if(g.open && config.gate.autoRestoreTime>0) {
    g.destroyedTime+=dt;
    if(g.destroyedTime>=config.gate.autoRestoreTime) c.gate=createGate(p,config);
  }
  if(c.shot) {c.shotAge+=dt;if(c.shotAge>=Math.max(l.displayTime,l.activeTime)) c.shot=null;}
  if(c.phase!=='idle' && wasStunned) cancel(c);
  const source = c.phase === 'charge' ? c.lanceSource : (i.lanceSource ?? 'keyboard');
  const interrupted = i.lanceInterrupted || (source === 'gamepad' && i.lancePadInterrupted);
  const released = source === 'gamepad' ? i.lancePadReleased : i.lanceKeyReleased;
  if (c.phase === 'charge') {
    if (interrupted) cancel(c, '入力が途切れたためランス中断');
    else if (!i.wings) cancel(c, '翼を収納したためランス中断');
    else if (s.grounded || s.mode !== 'glide') cancel(c, '飛行終了によりランス中断');
  }
  // 同時押しと羽ばたき継続は既存動作優先。失敗入力の予約・長押し再発動はしない。
  if(i.lance && c.phase==='idle' && !interrupted) {
    const speed=Math.hypot(s.vx,s.vy);
    if(i.action || s.flapHoldRemaining>0) c.message='羽ばたき・ジャンプ・反転を優先';
    else if(s.grounded || s.mode!=='glide' || !i.wings) c.message='ランスは飛行中のみ使用可能';
    else if(wasStunned || c.cooldown>0 || s.stamina<l.staminaCost || speed<l.minSpeed) c.message='ランス不可：速度・待ち時間・スタミナを確認';
    else {
      c.phase='charge';c.elapsed=0;c.savedVelocity={x:s.vx,y:s.vy};c.savedHeading=s.heading;
      c.aimOffset = 0;
      c.lanceSource = source;
      c.cooldown=l.cooldown;s.stamina-=l.staminaCost;s.jumpHoldRemaining=0;c.ramRemaining=0;
      c.message='溜め中';
    }
  }
  const serial=s.flapSerial;
  if(c.phase==='idle') step(s,i,dt,p);
  else {
    // ランスが成立した期間だけ通常の移動を置換。非発動時のstepは変更しない。
    s.cooldown=Math.max(0,s.cooldown-dt);s.reverseCooldown=Math.max(0,s.reverseCooldown-dt);
    s.stamina=Math.min(p.staminaMax,s.stamina+(s.grounded?p.groundRecovery:i.wings?p.glideRecovery:p.fallRecovery)*dt);
    s.flapExcess=0;s.flapRecoveryRemaining=0;s.landingMomentum=false;s.sink=0;
    c.elapsed+=dt;
    s.heading = wrapAngle(c.savedHeading + c.aimOffset);
    if(c.phase==='charge') {
      if(released || c.elapsed+1e-9>=l.chargeMaxTime) {
        s.vx=0;s.vy=0;c.phase='shot';c.elapsed=0;c.shot=lanceShape(s.x,s.y,s.heading,p.bodyHeight,l);
        c.shotAge=0;c.shotHit=false;c.message='ランス射出';
      } else if (i.x || i.y) {
        const limit = l.aimLimitDegrees * Math.PI / 180;
        const target = wrapAngle(Math.atan2(i.y, i.x) - c.savedHeading);
        c.aimOffset = approach(c.aimOffset, clamp(target, -limit, limit), l.aimSpeedDegrees * l.chargeAimScale * Math.PI / 180 * dt);
        s.heading = wrapAngle(c.savedHeading + c.aimOffset);
      }
    } else if(c.phase==='shot') {
      s.vx=0;s.vy=0;
      if(c.elapsed+1e-9>=l.recoilDelay) {
        const direction=Math.cos(s.heading);
        s.vx=-Math.sign(Math.abs(direction)>1e-6?direction:s.facing)*l.recoilX;s.vy=l.recoilY;
        s.grounded=false;c.phase='recoil';c.elapsed=0;c.message='反動';
      }
    } else if(c.phase==='recoil') {
      s.vy-=p.gravity*dt;
      if(c.elapsed+1e-9>=l.recoilTime) {c.phase='idle';c.message='操作復帰';}
    }
    const movementDt = c.phase === 'charge' ? dt * l.chargeMotionScale : dt;
    s.x+=s.vx*movementDt;s.y+=s.vy*movementDt;
    resolveCollisions(s,p,false,IDLE);
    if(s.stun>0) cancel(c);
    if(!s.grounded && s.stun===0) s.mode=i.wings?'glide':'fall';
    s.lastAction=c.message;
  }
  if(s.flapSerial!==serial) {c.ramRemaining=config.ram.duration;c.ramHit=false;}
  if(i.action && s.lastAction==='緊急反転') c.ramRemaining=0;
  const ram=c.ramRemaining>0;
  const target=c.gate;
  if (terrain.length) {
    const beforeTerrainSpeed = Math.hypot(s.vx,s.vy);
    for (const solid of terrain) collideSolid(s,previous,solid,p,i,wasStunned,'工場の壁');
    consumeFlapExcess(s,beforeTerrainSpeed,p);
  }
  if(!target.open && ram && !c.ramHit && ellipseContact(s.x,s.y,s.heading,p.bodyWidth*config.ram.size/2,p.bodyHeight*config.ram.size/2,target)) {
    damageGate(target,config.ram.damage+Math.hypot(s.vx,s.vy)*config.ram.speedFactor,'体当たり',false,config);
    c.ramHit=true;s.vx*=config.ram.velocityRetention;s.vy*=config.ram.velocityRetention;
  }
  if(!target.open && c.shot && c.shotAge<l.activeTime && !c.shotHit) {
    const contact=lanceContact(c.shot,target);
    if(contact) {
      const multiplier=contact.critical?l.criticalMultiplier:l.baseMultiplier+(l.tipMultiplier-l.baseMultiplier)*Math.pow(contact.progress,l.positionExponent);
      damageGate(target,l.speedToDamage(Math.hypot(c.savedVelocity.x,c.savedVelocity.y))*multiplier,'ランス',contact.critical,config);
      c.shotHit=true;
    }
  }
  const gateBlocks = !target.open && !(ram && config.ram.bypassGateCollision);
  if(gateBlocks) {
    const beforeSpeed=Math.hypot(s.vx,s.vy);
    collideSolid(s,previous,target,p,i,wasStunned);
    consumeFlapExcess(s,beforeSpeed,p);
  }
  // 台を走り抜けた場合は接触判定の後で滑空へ。能動的な離陸は既に別のモードへ移行済み。
  if (wasGrounded && !s.grounded && s.mode === 'ground' && !wasStunned && i.wings && Math.abs(s.vx) > 1e-6) {
    s.heading = s.vx > 0 ? 0 : Math.PI;
    s.facing = Math.sign(s.vx);
    s.mode = 'glide';
    s.foldElapsed = 0;
    s.landingMomentum = false;
    s.lastAction = '足場から滑空';
  }
  if ((terrain.length || gateBlocks) && (s.grounded || s.stun>0)) {
    s.jumpHoldRemaining=0;
    if(s.flapHoldRemaining>0) finishFlap(s,p);
    if(s.stun>0) s.landingMomentum=false;
  }
  if(s.stun>0 && c.phase!=='idle') cancel(c);
  else if(s.grounded && c.phase==='charge') cancel(c, '着地によりランス中断');
}
