import { PARAMETERS, type Parameters } from '../config/parameters.ts';
import { approach, clamp, impactAngle, isRearInput, magnitude, normalize, turnToward, wrapAngle } from './math.ts';

export type Input = {
  x: number; y: number; wings: boolean; action: boolean; actionHeld: boolean;
  lance?: boolean;
  lanceSource?: 'keyboard' | 'gamepad';
  lanceKeyReleased?: boolean;
  lancePadReleased?: boolean;
  lanceInterrupted?: boolean;
  lancePadInterrupted?: boolean;
};
export const IDLE: Input = { x: 0, y: 0, wings: false, action: false, actionHeld: false };
export type Mode = 'ground' | 'glide' | 'folding' | 'fall' | 'stun';
export type State = {
  x: number; y: number; vx: number; vy: number; heading: number; facing: number;
  grounded: boolean; mode: Mode; wing: number; foldElapsed: number; foldStartAngle: number;
  sink: number; stamina: number; cooldown: number; reverseCooldown: number; stun: number;
  jumpHoldRemaining: number; flapHoldRemaining: number; landingMomentum: boolean;
  flapExcess: number; flapRecoveryRemaining: number;
  lastImpact: { surface: string; speed: number; angle: number; stun: number } | null;
  lastAction: string;
  // 通常羽ばたき成立の通し番号。戦闘側が読み取り、移動計算には使わない。
  flapSerial: number;
  lastAirTurn?: { reverse: boolean; beforeSpeed: number; afterSpeed: number; angleDegrees: number };
};
export function createState(p: Parameters = PARAMETERS): State {
  return { x: p.roomWidth * 0.25, y: p.bodyHeight / 2, vx: 0, vy: 0,
    heading: Math.PI / 2, facing: 1, grounded: true, mode: 'ground', wing: 0,
    foldElapsed: 0, foldStartAngle: 0, sink: 0,
    stamina: p.staminaMax, cooldown: 0, reverseCooldown: 0, stun: 0,
    jumpHoldRemaining: 0, flapHoldRemaining: 0, landingMomentum: false,
    flapExcess: 0, flapRecoveryRemaining: 0,
    lastImpact: null, lastAction: '開始', flapSerial: 0 };
}
export function turnRate(speed: number, p: Parameters) {
  return p.turnRate / (1 + p.turnSpeedFactor * speed / p.baseSpeed);
}
function limitSpeed(s: State, p: Parameters) {
  const speed = magnitude(s.vx, s.vy);
  if (speed > p.maxSpeed) { s.vx *= p.maxSpeed / speed; s.vy *= p.maxSpeed / speed; }
}
// 羽ばたき以外の減速も超過分から差し引き、既に失った加速を二重に回収しない。
export function consumeFlapExcess(s: State, beforeSpeed: number, p: Parameters) {
  const speed = magnitude(s.vx, s.vy);
  s.flapExcess = Math.min(Math.max(0, speed - p.flapAccelerationSpeedCap),
    Math.max(0, s.flapExcess - Math.max(0, beforeSpeed - speed)));
}

function recoverFlapSpeed(s: State, dt: number, p: Parameters) {
  const speed = magnitude(s.vx, s.vy);
  const duration = Math.min(dt, s.flapRecoveryRemaining);
  const fraction = s.flapRecoveryRemaining > 0 ? duration / s.flapRecoveryRemaining : 1;
  const loss = Math.min(s.flapExcess * fraction, Math.max(0, speed - p.flapAccelerationSpeedCap));
  if (speed > 0) {
    s.vx *= (speed - loss) / speed;
    s.vy *= (speed - loss) / speed;
  }
  s.flapExcess = Math.max(0, s.flapExcess - loss);
  s.flapRecoveryRemaining = Math.max(0, s.flapRecoveryRemaining - duration);
  if (s.flapRecoveryRemaining <= 1e-9) {
    s.flapRecoveryRemaining = 0;
    s.flapExcess = 0;
  }
}

export function finishFlap(s: State, p: Parameters) {
  s.flapHoldRemaining = 0;
  s.cooldown = Math.max(0, p.flapCooldown);
  s.flapRecoveryRemaining = s.cooldown;
  if (s.cooldown === 0) recoverFlapSpeed(s, 0, p);
}

// 継続は新規押下から開始した羽ばたきだけに適用する。保持だけでは再発動しない。
function continueFlap(s: State, i: Input, dt: number, p: Parameters) {
  const speed = magnitude(s.vx, s.vy);
  if (s.stamina <= 0) {
    finishFlap(s, p);
    return;
  }
  // 時間上限・スタミナに届く最後のtickは、その到達時点までだけ消費する。
  const staminaTime = p.flapHoldStaminaRate > 0 ? s.stamina / p.flapHoldStaminaRate : Infinity;
  const duration = Math.min(dt, s.flapHoldRemaining, staminaTime);
  const dir = i.x === 0 && i.y === 0 ? { x: 0, y: 1 } : normalize(i.x, i.y);
  const target = Math.atan2(dir.y, dir.x);
  const current = speed > 1e-6 ? Math.atan2(s.vy, s.vx) : target;
  // 方向修正も時間ベースにし、物理tick数による長押し性能の差を抑える。
  const correction = 1 - Math.pow(1 - clamp(p.flapDirection, 0, 1), duration / p.flapHoldMaxTime);
  const angle = current + wrapAngle(target - current) * correction;
  const nextSpeed = Math.min(p.maxSpeed, Math.max(0, speed + p.flapHoldAcceleration * duration));
  s.flapExcess += Math.max(0, nextSpeed - Math.max(speed, p.flapAccelerationSpeedCap));
  s.vx = Math.cos(angle) * nextSpeed;
  s.vy = Math.sin(angle) * nextSpeed;
  s.sink = 0;
  s.stamina = Math.max(0, s.stamina - p.flapHoldStaminaRate * duration);
  s.flapHoldRemaining = Math.max(0, s.flapHoldRemaining - duration);
  if (s.flapHoldRemaining <= 1e-9 || s.stamina <= 1e-9) finishFlap(s, p);
}

// 新規押下だけで開始し、ジャンプ・通常羽ばたき・反転の競合をなくす。
function airAction(s: State, i: Input, rear: boolean, p: Parameters) {
  const shared = !rear || p.reverseSharesResources;
  const cost = shared ? p.staminaCost : p.reverseCost;
  const cooldown = shared ? s.cooldown : s.reverseCooldown;
  if (!i.action || s.stamina < cost || cooldown > 0) return false;
  const dir = i.x === 0 && i.y === 0 ? { x: 0, y: 1 } : normalize(i.x, i.y);
  const speed = magnitude(s.vx, s.vy);
  let nextSpeed: number;
  let angle: number;
  if (rear) {
    const loss = p.reverseLowLoss + (p.reverseHighLoss - p.reverseLowLoss) * clamp(speed / p.maxSpeed, 0, 1);
    nextSpeed = speed * (1 - loss);
    angle = Math.atan2(dir.y, dir.x);
    s.heading = angle;
    s.lastAction = '緊急反転';
  } else {
    // 全量を加算し、今回の羽ばたきで生じた超過分を終了後に回収する。
    const verticalChange = -dir.y * p.flapVerticalEffect;
    nextSpeed = Math.min(p.maxSpeed, Math.max(0, speed + p.flapImpulse + verticalChange));
    s.flapExcess += Math.max(0, nextSpeed - Math.max(speed, p.flapAccelerationSpeedCap));
    const target = Math.atan2(dir.y, dir.x);
    angle = speed < 1e-6 ? target : Math.atan2(s.vy, s.vx) + wrapAngle(target - Math.atan2(s.vy, s.vx)) * p.flapDirection;
    s.heading = target;
    s.lastAction = '羽ばたき';
    s.flapSerial++;
  }
  s.lastAirTurn = {
    reverse: rear,
    beforeSpeed: speed,
    afterSpeed: nextSpeed,
    angleDegrees: Math.abs(wrapAngle(angle - Math.atan2(s.vy, s.vx))) * 180 / Math.PI,
  };
  s.vx = Math.cos(angle) * nextSpeed;
  s.vy = Math.sin(angle) * nextSpeed;
  consumeFlapExcess(s, speed, p);
  s.sink = 0;
  s.stamina -= cost;
  if (rear) {
    if (shared) s.cooldown = p.flapCooldown;
    else s.reverseCooldown = p.reverseCooldown;
  } else {
    s.flapHoldRemaining = i.actionHeld && s.stamina > 0
      ? Math.max(0, p.flapHoldMaxTime) : 0;
    if (s.flapHoldRemaining === 0) finishFlap(s, p);
  }
  return !rear;
}

function groundMove(s: State, i: Input, dt: number, p: Parameters) {
  s.sink = 0;
  if (!i.wings || Math.abs(s.vx) < p.baseSpeed) s.landingMomentum = false;
  if (i.x === 0) {
    const friction = i.wings ? p.groundFrictionOpen : p.groundFrictionFolded;
    s.vx = approach(s.vx, 0, friction * dt);
  }
  else {
    s.facing = Math.sign(i.x);
    // 高速着陸でも水平速度を代入し直さず、現在値から目標へ接近させる。
    if (s.vx * i.x < 0) s.vx = approach(s.vx, 0, p.groundBrake * dt);
    else if (!(s.landingMomentum && i.wings && Math.abs(s.vx) >= p.baseSpeed)) {
      const target = Math.sign(i.x) * (i.wings ? p.baseSpeed : p.walkSpeed);
      const rate = Math.abs(s.vx) > Math.abs(target) ? p.groundCoast : p.baseAcceleration;
      s.vx = approach(s.vx, target, rate * dt);
    }
  }
  // 地上の表示姿勢は直立。左右の向きは facing で別に保持する。
  s.heading = Math.PI / 2;
  if (i.action) {
    s.vy = i.wings ? p.jumpVelocityOpen : p.jumpVelocityFolded;
    s.grounded = false; s.mode = 'fall'; s.lastAction = 'ジャンプ';
    s.jumpHoldRemaining = i.actionHeld ? Math.max(0, p.jumpHoldMaxTime) : 0;
    s.landingMomentum = false;
    // 左右入力付きの翼展開ジャンプは、開始時から入力方向の飛行姿勢にする。
    // 直立からの姿勢継承は、方向指定のないニュートラル時に適用する。
    if (i.wings && i.x !== 0) {
      s.heading = Math.atan2(i.y, i.x);
      s.mode = 'glide';
    }
    return;
  }
  const angle = Math.atan2(Math.max(0, i.y), Math.abs(i.x)) * 180 / Math.PI;
  if (i.wings && i.y > 0 && Math.abs(s.vx) >= p.takeoffSpeed &&
      angle >= p.takeoffMinAngle && angle <= p.takeoffMaxAngle) {
    // 真上入力にも対応。飛行開始時だけ蓄積した速度を入力方向へ向ける。
    const dir = normalize(i.x, i.y);
    const speed = Math.abs(s.vx);
    s.vx = dir.x * speed; s.vy = dir.y * speed;
    s.heading = Math.atan2(dir.y, dir.x); s.mode = 'glide'; s.grounded = false;
    s.landingMomentum = false;
    s.lastAction = '走行離陸';
  }
}
function glideMove(s: State, i: Input, dt: number, gravityDt: number, p: Parameters, recoveringFlap: boolean) {
  const beforeSpeed = magnitude(s.vx, s.vy);
  let rear = isRearInput(s.heading, i.x, i.y, p.rearArcDegrees);
  // 自然沈下ぶんを除く飛行速度を扱い、自然落下から下降加速を生成しない。
  let speed = magnitude(s.vx, s.vy + s.sink);
  let angle = speed > 1e-6 ? Math.atan2(s.vy + s.sink, s.vx) : s.heading;
  const rate = turnRate(speed, p);
  if ((i.x || i.y) && !rear) s.heading = turnToward(s.heading, Math.atan2(i.y, i.x), rate * dt);
  angle = turnToward(angle, s.heading, rate * p.velocityTurnRatio * dt);
  // 壁へ向いて接触中は、残った上下速度を基準速度へ加速し続けない。
  // 真上・真下の機首は浮動小数点誤差で壁向きと判定しない。
  const noseX = Math.cos(s.heading);
  const pushingWall = (s.x <= p.bodyWidth / 2 && noseX < -1e-6) ||
    (s.x >= p.roomWidth - p.bodyWidth / 2 && noseX > 1e-6);
  if (rear) {
    speed = approach(speed, 0, p.airBrake * dt);
    s.lastAction = '空中ブレーキ';
    if (speed === 0) {
      s.heading = wrapAngle(s.heading + Math.PI);
      angle = s.heading;
      rear = false;
      s.lastAction = '停止による自動反転';
    }
  } else {
    // 水平な機首でも、壁沿いに残った上向き移動には上昇の速度消費を適用。
    const ascent = Math.max(0, Math.sin(s.heading), pushingWall ? Math.sin(angle) : 0);
    const descent = i.y < 0 ? Math.max(0, -Math.sin(s.heading)) : 0;
    // 超過分がある間は終了後の回収処理が自然減速を担当する。
    if (ascent < 0.02 && !pushingWall && speed < p.baseSpeed) {
      speed = approach(speed, p.baseSpeed, p.baseAcceleration * dt);
    } else if (speed > p.baseSpeed && s.flapExcess === 0) {
      speed = approach(speed, p.baseSpeed, p.airCoast * dt);
    }
    speed = Math.max(0, speed + (descent * p.diveAcceleration - ascent * p.climbCost) * dt);
  }
  s.sink = approach(s.sink, p.naturalSink, p.glideGravity * gravityDt);
  s.vx = Math.cos(angle) * speed;
  s.vy = Math.sin(angle) * speed - s.sink;
  if (speed < p.minClimbSpeed && s.vy > 0) s.vy = 0;
  consumeFlapExcess(s, beforeSpeed, p);
  if (recoveringFlap) recoverFlapSpeed(s, dt, p);
  const startedFlap = s.flapHoldRemaining === 0 && airAction(s, i, rear, p);
  const continuingFlap = s.flapHoldRemaining > 0;
  if (continuingFlap) continueFlap(s, i, dt, p);
  return startedFlap || continuingFlap;
}
// 接触位置の補正は速度・ペナルティから独立。箱型ルームでは境界へのクランプで貫通を防ぐ。
export function correctPosition(s: State, p: Parameters) {
  const contacts: { surface: string; nx: number; ny: number }[] = [];
  const hx = p.bodyWidth / 2, hy = p.bodyHeight / 2;
  if (s.x < hx) { s.x = hx; contacts.push({ surface: '左壁', nx: 1, ny: 0 }); }
  if (s.x > p.roomWidth - hx) { s.x = p.roomWidth - hx; contacts.push({ surface: '右壁', nx: -1, ny: 0 }); }
  if (s.y <= hy && s.vy <= 0) { s.y = hy; contacts.push({ surface: '床', nx: 0, ny: 1 }); }
  if (s.y > p.roomHeight - hy) { s.y = p.roomHeight - hy; contacts.push({ surface: '天井', nx: 0, ny: -1 }); }
  s.grounded = contacts.some(c => c.surface === '床') || (s.y === hy && s.vy === 0);
  return contacts;
}
export function resolveCollisions(s: State, p: Parameters, immune: boolean, input: Input = IDLE,
  suppliedContacts?: { surface: string; nx: number; ny: number }[]) {
  const beforeX = s.vx, beforeY = s.vy;
  const beforeSpeed = magnitude(beforeX, beforeY);
  const wasGrounded = s.grounded;
  const contacts = suppliedContacts ?? correctPosition(s, p);
  const wingRule = s.mode === 'glide' || (s.mode === 'folding' &&
    s.foldElapsed / Math.max(p.wingCloseTime, 1e-6) < p.foldCollisionSwitch);
  const wingLanding = !wasGrounded && s.mode === 'glide' && contacts.some(contact => contact.surface === '床');
  let floorLoss = 0, otherLoss = 0, stun = 0;
  for (const contact of contacts) {
    const inward = -(beforeX * contact.nx + beforeY * contact.ny);
    if (inward <= 1e-7) continue;
    const angle = impactAngle(inward, beforeSpeed);
    // 既に接地している状態の床保持は新しい衝突にしない。
    const safe = contact.surface === '床' && wingRule && angle <= p.safeLandingAngle;
    if (!immune && !(wasGrounded && contact.surface === '床')) {
      const strength = wingRule ? inward : beforeSpeed;
      const threshold = wingRule ? p.wingImpactThreshold : p.foldImpactThreshold;
      let thisStun = 0;
      if (!safe && strength >= threshold) {
        thisStun = p.stunMin + (p.stunMax - p.stunMin) * clamp((strength - threshold) / Math.max(0.01, p.maxSpeed - threshold), 0, 1);
        stun = Math.max(stun, thisStun);
      }
      if (!safe && (wingRule || strength >= threshold)) {
        const loss = p.collisionLoss * (wingRule ? inward / Math.max(beforeSpeed, 1e-6) : 1);
        if (contact.surface === '床') floorLoss = Math.max(floorLoss, loss);
        else otherLoss = Math.max(otherLoss, loss);
      }
      s.lastImpact = { surface: contact.surface, speed: beforeSpeed, angle, stun: thisStun };
      if (safe) s.lastAction = '安全な滑空着陸';
    }
    if (contact.surface === '天井') s.jumpHoldRemaining = 0;
    // 法線成分を除去し、壁沿い・床沿いの速度を残す。反射は追加しない。
    const normal = s.vx * contact.nx + s.vy * contact.ny;
    if (normal < 0) { s.vx -= normal * contact.nx; s.vy -= normal * contact.ny; }
  }
  // 非スタンの翼展開着陸は、進行方向入力がある場合に水平速度を引き継ぐ。
  // 同時に壁などへ接触した場合の補正とペナルティは、各接触面で計算する。
  const preserveLandingSpeed = wingLanding && !immune && stun === 0 && input.wings &&
    Math.abs(beforeX) >= p.baseSpeed && beforeX * input.x > 0;
  const loss = Math.max(otherLoss, preserveLandingSpeed ? 0 : floorLoss);
  // 角で複数面に接触しても最も強いペナルティを一度だけ適用。
  s.vx *= 1 - loss; s.vy *= 1 - loss;
  if (wingLanding) s.landingMomentum = !immune && stun === 0 && Math.abs(s.vx) >= p.baseSpeed;
  if (stun > 0) { s.stun = stun; s.mode = 'stun'; s.lastAction = '衝突スタン'; }
  else if (s.grounded && !immune) { s.mode = 'ground'; s.sink = 0; }
}

export function step(s: State, input: Input, dt: number, p: Parameters = PARAMETERS) {
  const i = { ...IDLE, ...input, ...normalize(input.x, input.y) };
  const wasStunned = s.stun > 0;
  const wasRecoveringFlap = s.flapRecoveryRemaining > 0;
  const beforeMovementSpeed = magnitude(s.vx, s.vy);
  s.cooldown = Math.max(0, s.cooldown - dt);
  s.reverseCooldown = Math.max(0, s.reverseCooldown - dt);
  s.stun = Math.max(0, s.stun - dt);
  if (!i.actionHeld || wasStunned || i.action) s.jumpHoldRemaining = 0;
  if (s.flapHoldRemaining > 0 && (!i.actionHeld || !i.wings || wasStunned || i.action)) finishFlap(s, p);
  const gravityDt = dt - Math.min(dt, s.jumpHoldRemaining);
  let usedFlap = false;
  if (wasStunned) {
    // 終了するtickも無操作・衝突免疫を保持し、次tickから復帰。
    s.vy -= p.gravity * dt;
    s.mode = 'stun';
  } else if (s.grounded) {
    s.mode = 'ground';
    groundMove(s, i, dt, p);
  } else if (i.wings) {
    // ニュートラルでの翼展開は直前の姿勢を継承。方向入力による旋回は glideMove で行う。
    if (s.mode !== 'glide') s.sink = 0;
    s.mode = 'glide'; s.foldElapsed = 0;
    s.landingMomentum = false;
    usedFlap = glideMove(s, i, dt, gravityDt, p, wasRecoveringFlap);
  } else {
    if (s.mode === 'glide') { s.mode = 'folding'; s.foldElapsed = 0; s.foldStartAngle = s.heading; s.lastAction = '翼収納'; }
    if (s.mode === 'folding') {
      s.foldElapsed += dt;
      // 直立時の機首（頭方向）は90度。描画も同じ姿勢へ移行する。
      s.heading = s.foldStartAngle + wrapAngle(Math.PI / 2 - s.foldStartAngle) * clamp(s.foldElapsed / Math.max(p.wingCloseTime, 1e-6), 0, 1);
      if (s.foldElapsed >= p.wingCloseTime) s.mode = 'fall';
    } else { s.mode = 'fall'; s.heading = Math.PI / 2; }
    s.landingMomentum = false;
    s.vy -= p.gravity * gravityDt;
  }
  const targetWing = i.wings && !wasStunned ? 1 : 0;
  if (s.mode !== 'glide') consumeFlapExcess(s, beforeMovementSpeed, p);
  s.wing = approach(s.wing, targetWing, dt / Math.max(targetWing ? p.wingOpenTime : p.wingCloseTime, 1e-6));
  const beforeLimitSpeed = magnitude(s.vx, s.vy);
  limitSpeed(s, p);
  consumeFlapExcess(s, beforeLimitSpeed, p);
  if (wasRecoveringFlap && s.mode !== 'glide') recoverFlapSpeed(s, dt, p);
  s.x += s.vx * dt; s.y += s.vy * dt;
  const beforeCollisionSpeed = magnitude(s.vx, s.vy);
  resolveCollisions(s, p, wasStunned, i);
  consumeFlapExcess(s, beforeCollisionSpeed, p);
  s.jumpHoldRemaining = Math.max(0, s.jumpHoldRemaining - dt);
  if (s.grounded || s.stun > 0) {
    s.jumpHoldRemaining = 0;
    if (s.flapHoldRemaining > 0) finishFlap(s, p);
  }
  if (s.stun > 0) s.landingMomentum = false;
  if (wasStunned && s.stun === 0) { s.mode = s.grounded ? 'ground' : 'fall'; s.heading = Math.PI / 2; }
  const recovery = wasStunned || s.stun > 0 ? p.stunRecovery : usedFlap ? 0 : s.grounded ? p.groundRecovery : s.mode === 'glide' ? p.glideRecovery : p.fallRecovery;
  s.stamina = clamp(s.stamina + recovery * dt, 0, p.staminaMax);
  if (Math.abs(s.vx) > 0.01) s.facing = Math.sign(s.vx);
}
