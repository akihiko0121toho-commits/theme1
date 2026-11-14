import test from 'node:test';
import assert from 'node:assert/strict';
import { PARAMETERS } from '../src/config/parameters.ts';
import { KEYS } from '../src/config/keys.ts';
import { createState, step, IDLE, resolveCollisions, turnRate } from '../src/simulation/world.ts';
import { isRearInput, impactAngle } from '../src/simulation/math.ts';
const params = () => ({ ...PARAMETERS });
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a-b)<eps, a+' != '+b);
function ticks(s, input, count, p) { for(let n=0;n<count;n++) step(s,{...IDLE,...input},p.fixedStep,p); }
function flying(p, vx=9, vy=0, heading=0) {
 const s=createState(p); Object.assign(s,{x:24,y:15,grounded:false,mode:'glide',vx,vy,heading,wing:1}); return s;
}
test('歩行と走行は時間をかけて目標へ到達し共通の基準速度を使う',()=>{
 const p=params(), s=createState(p); ticks(s,{x:1},100,p); near(s.vx,p.walkSpeed);
 const runTicks = Math.ceil((p.baseSpeed - s.vx) / (p.baseAcceleration * p.fixedStep)) + 1;
 ticks(s,{x:1,wings:true},runTicks,p); near(s.vx,p.baseSpeed);
});
test('真上入力と斜め上入力で助走から離陸できる',()=>{
 for(const x of [0,1]){const p=params(),s=createState(p);s.vx=p.takeoffSpeed+p.groundFrictionOpen*p.fixedStep;step(s,{x,y:1,wings:true,action:false},p.fixedStep,p);assert.equal(s.grounded,false);assert.equal(s.mode,'glide');assert.ok(s.vy>0);}
});
test('地上Spaceは一度のジャンプで、空中Mから滑空へ移る',()=>{
 const p=params(),s=createState(p);step(s,{...IDLE,action:true},p.fixedStep,p);assert.equal(s.lastAction,'ジャンプ');near(s.vy,p.jumpVelocityFolded);
 step(s,{...IDLE,wings:true},p.fixedStep,p);assert.equal(s.mode,'glide');assert.equal(s.lastAction,'ジャンプ');
});

test('ニュートラルで翼を展開したジャンプは、左右の向きによらず直立姿勢を維持する', () => {
  const p = params();
  for (const facing of [-1, 1]) {
    const s = createState(p);
    s.facing = facing;
    step(s, { ...IDLE, wings: true, action: true }, p.fixedStep, p);
    near(s.heading, Math.PI / 2);
    step(s, { ...IDLE, wings: true }, p.fixedStep, p);
    assert.equal(s.mode, 'glide');
    near(s.heading, Math.PI / 2);
    near(s.vx, 0);
  }
});

test('左右入力付きの翼展開ジャンプは開始時から入力方向へ向き、ジャンプとして一度だけ処理する', () => {
  const p = params();
  for (const x of [-1, 1]) {
    for (const y of [-1, 0, 1]) {
      const s = createState(p);
      // 地上で最後に向いていた方向より、今回の入力方向を優先する。
      s.facing = -x;
      step(s, { x, y, wings: true, action: true }, p.fixedStep, p);
      assert.equal(s.grounded, false);
      assert.equal(s.mode, 'glide');
      near(s.heading, Math.atan2(y, x));
      near(s.vy, p.jumpVelocityOpen);
      assert.equal(s.lastAction, 'ジャンプ');
      near(s.stamina, p.staminaMax);
      near(s.cooldown, 0);
      near(s.reverseCooldown, 0);

      const heading = s.heading;
      step(s, { ...IDLE, wings: true }, p.fixedStep, p);
      near(s.heading, heading);
    }
  }
});

test('翼を収納した左右入力ジャンプは直立姿勢で跳ぶ', () => {
  const p = params();
  for (const x of [-1, 1]) {
    const s = createState(p);
    step(s, { ...IDLE, x, action: true }, p.fixedStep, p);
    assert.equal(s.mode, 'fall');
    near(s.heading, Math.PI / 2);
    near(s.vy, p.jumpVelocityFolded);
  }
});

test('垂直落下と翼収納途中からのニュートラル展開は、それぞれ直前の姿勢を維持する', () => {
  const p = params();
  const falling = flying(p, 0, -8, Math.PI / 2);
  falling.mode = 'fall';
  step(falling, { ...IDLE, wings: true }, p.fixedStep, p);
  near(falling.heading, Math.PI / 2);

  const folding = flying(p, 9, 0, -0.4);
  step(folding, IDLE, p.fixedStep, p);
  const previousHeading = folding.heading;
  assert.equal(folding.mode, 'folding');
  step(folding, { ...IDLE, wings: true }, p.fixedStep, p);
  assert.equal(folding.mode, 'glide');
  near(folding.heading, previousHeading);
});

test('翼展開後の方向入力で、継承した直立姿勢から旋回できる', () => {
  const p = params();
  for (const x of [-1, 1]) {
    const s = flying(p, 0, 8, Math.PI / 2);
    s.mode = 'fall';
    step(s, { ...IDLE, wings: true, x }, p.fixedStep, p);
    assert.equal(s.mode, 'glide');
    assert.ok(x * (s.heading - Math.PI / 2) < 0);
    assert.ok(Math.abs(s.heading - Math.PI / 2) < p.turnRate * p.fixedStep);
  }
});

test('左右の壁に向けた水平滑空は、残った上向き速度で継続上昇しない', () => {
  const p = params();
  for (const direction of [-1, 1]) {
    for (const x of [0, direction]) {
      const heading = direction < 0 ? Math.PI : 0;
      const s = flying(p, direction, 5, heading);
      s.x = direction < 0 ? p.bodyWidth / 2 : p.roomWidth - p.bodyWidth / 2;
      s.y = 5;
      let peak = s.y;
      for (let tick = 0; tick < 240; tick++) {
        step(s, { ...IDLE, wings: true, x }, p.fixedStep, p);
        peak = Math.max(peak, s.y);
        near(s.stun, 0);
      }
      near(s.heading, heading);
      assert.ok(s.vy < 0, '上向き速度が解消した後は自然降下する');
      assert.ok(s.y < peak, '上昇が止まって高度が下がる');
      assert.ok(peak < 7, '壁から継続的な上昇加速を得ない');
    }
  }
});

test('壁に向けた低速接触でも自然降下し、反対入力で壁から離れられる', () => {
  const p = params();
  for (const direction of [-1, 1]) {
    const heading = direction < 0 ? Math.PI : 0;
    const s = flying(p, direction * 3, 0, heading);
    const wallX = direction < 0 ? p.bodyWidth / 2 : p.roomWidth - p.bodyWidth / 2;
    s.x = wallX;
    s.y = 10;
    ticks(s, { wings: true }, 120, p);
    assert.ok(s.y < 9.8);
    assert.ok(s.vy < 0);
    near(s.stun, 0);

    step(s, { ...IDLE, wings: true, x: -direction, action: true }, p.fixedStep, p);
    assert.ok(s.vx * -direction > 0, '停止反転後に壁から離れる方向へ羽ばたける');
    ticks(s, { wings: true, x: -direction }, 60, p);
    assert.ok(-direction * (s.x - wallX) > 0.1);
  }
});
test('自然沈下は意図的な急降下の加速を生成しない',()=>{
 const p=params(),s=flying(p,p.baseSpeed);
 const sinkTicks=Math.ceil(p.naturalSink/p.glideGravity/p.fixedStep);
 ticks(s,{wings:true},sinkTicks,p);
 near(s.vx,p.baseSpeed); assert.ok(s.vy<0);near(s.sink,p.naturalSink);
});
test('意図的な下入力では基準速度を超える',()=>{
 const p=params(),s=flying(p,0,-p.baseSpeed,-Math.PI/2);
 s.y = p.roomHeight / 2;
 ticks(s,{y:-1,wings:true},30,p);
 assert.ok(Math.hypot(s.vx,s.vy)>p.baseSpeed+2);
});
test('速度不足では上昇できず、高速時ほど旋回が遅い',()=>{
 const p=params(),s=flying(p,0,2,Math.PI/2);step(s,{...IDLE,wings:true,y:1},p.fixedStep,p);assert.ok(s.vy<=0);assert.ok(turnRate(25,p)<turnRate(3,p));
});
test('後方120度判定は機首が基準で境界の内外を区別する',()=>{
 assert.equal(isRearInput(0,-1,0,120),true);
 assert.equal(isRearInput(Math.PI,-1,0,120),false);
 assert.equal(isRearInput(0,Math.cos(121*Math.PI/180),Math.sin(121*Math.PI/180),120),true);
 assert.equal(isRearInput(0,Math.cos(119*Math.PI/180),Math.sin(119*Math.PI/180),120),false);
 near(impactAngle(5,10),30);
});
test('後方入力は通常旋回せずにブレーキをかける',()=>{
 const p=params(),s=flying(p);step(s,{...IDLE,wings:true,x:-1},p.fixedStep,p);near(s.heading,0);assert.ok(s.vx<9);
});
test('羽ばたきは方向修正、資源消費、クールダウンを適用する',()=>{
 const p=params(),s=flying(p);step(s,{...IDLE,wings:true,y:1,action:true},p.fixedStep,p);
 assert.equal(s.lastAction,'羽ばたき');assert.ok(s.vy>8);assert.ok(s.stamina<p.staminaMax);near(s.cooldown,p.flapCooldown);
 const cooldown=s.cooldown, stamina=s.stamina;
 step(s,{...IDLE,wings:true,y:1,action:true},p.fixedStep,p);
 assert.ok(s.cooldown<cooldown);assert.ok(s.stamina>=stamina);
});
test('羽ばたき上限と最大速度を分離し、超過速度を切り下げない',()=>{
 // 17と28を別々の上限とする、この検証専用の条件。
 const p=params();p.flapAccelerationSpeedCap=17;p.maxSpeed=28;p.baseSpeed=9;
 const s=flying(p,23);step(s,{...IDLE,wings:true,x:1,action:true},p.fixedStep,p);
 assert.ok(Math.hypot(s.vx,s.vy)>p.flapAccelerationSpeedCap);
 const t=flying(p,16.9);step(t,{...IDLE,wings:true,x:1,action:true},p.fixedStep,p);assert.ok(Math.hypot(t.vx,t.vy)>p.flapAccelerationSpeedCap);assert.ok(Math.hypot(t.vx,t.vy)<=p.maxSpeed);
 const u=flying(p,0,-100,-Math.PI/2);step(u,{...IDLE,wings:true,y:-1},p.fixedStep,p);assert.ok(Math.hypot(u.vx,u.vy)<=p.maxSpeed+1e-6);
});
test('スタミナ不足で羽ばたけない。入力なしの羽ばたきは上向き',()=>{
 const p=params(),s=flying(p);s.stamina=0;step(s,{...IDLE,wings:true,action:true},p.fixedStep,p);assert.notEqual(s.lastAction,'羽ばたき');
 const t=flying(p);step(t,{...IDLE,wings:true,action:true},p.fixedStep,p);assert.equal(t.lastAction,'羽ばたき');assert.ok(t.vy>0);
});
test('緊急反転は高速ほど大きく速度を失い、初期値は資源共有',()=>{
 // このテストの「最大速度付近・資源共有」という検証条件を明示する。
 const p=params();p.maxSpeed=28;p.reverseSharesResources=true;
 const s=flying(p,27);step(s,{...IDLE,wings:true,x:-1,action:true},p.fixedStep,p);
 assert.ok(s.vx<0);assert.equal(s.lastAction,'緊急反転');assert.ok(Math.hypot(s.vx,s.vy)<16);assert.ok(s.cooldown>0);
 const low=flying(p,3);step(low,{...IDLE,wings:true,x:-1,action:true},p.fixedStep,p);assert.ok(Math.abs(low.vx)>2);
});
test('独立資源設定では通常羽ばたき待ち中も緊急反転できる',()=>{
 const p=params();p.reverseSharesResources=false;const s=flying(p);s.cooldown=1;
 step(s,{...IDLE,wings:true,x:-1,action:true},p.fixedStep,p);assert.equal(s.lastAction,'緊急反転');assert.ok(s.reverseCooldown>0);
});
test('翼収納は水平速度を維持して重力を受け、直立へ移行する',()=>{
 const p=params(),s=flying(p,12,0,-0.4);step(s,IDLE,p.fixedStep,p);near(s.vx,12);assert.ok(s.vy<0);assert.equal(s.mode,'folding');
 ticks(s,{},40,p);assert.equal(s.mode,'fall');near(s.heading,Math.PI/2);
});
test('安全滑空着陸は角度が浅ければ高速でも水平速度を保持',()=>{
 const p=params(),s=flying(p,22,-1);s.y=0.8;
 resolveCollisions(s,p,false);near(s.vx,22);assert.equal(s.stun,0);assert.equal(s.grounded,true);
});
test('収納中の衝突切替進捗を変更できる',()=>{
 const p=params();p.foldImpactThreshold=10;
 const s=flying(p,15,-0.5);s.y=0.8;s.mode='folding';s.foldElapsed=0.05;
 resolveCollisions(s,p,false);assert.equal(s.stun,0);
 p.foldCollisionSwitch=0;const t=flying(p,15,-0.5);t.y=0.8;t.mode='folding';t.foldElapsed=0.05;resolveCollisions(t,p,false);assert.ok(t.stun>0);
});
test('翼展開時は同じ高速でも45度のスタンが90度より短い',()=>{
 const p=params(),s=flying(p,20,0),t=flying(p,Math.sqrt(200),Math.sqrt(200));s.x=t.x=p.roomWidth;
 resolveCollisions(s,p,false);resolveCollisions(t,p,false);assert.ok(s.stun>t.stun);assert.ok(t.stun>0);
});
test('翼収納は角度に関係なく全速度で床・壁・天井を判定',()=>{
 const p=params(),a=flying(p,15,-1),b=flying(p,15,-1),c=flying(p,15,1);
 for(const s of [a,b,c])s.mode='fall';a.y=0.8;b.x=p.roomWidth;c.y=p.roomHeight;
 resolveCollisions(a,p,false);resolveCollisions(b,p,false);resolveCollisions(c,p,false);near(a.stun,b.stun);near(a.stun,c.stun);
});
test('スタン中は落下・位置補正のみで追加減速や延長を受けない',()=>{
 const p=params(),s=flying(p,18,-8);s.stun=1;s.mode='stun';s.x=p.roomWidth;s.y=0.8;
 step(s,{...IDLE,wings:true,action:true,x:-1},p.fixedStep,p);near(s.stun,1-p.fixedStep);assert.equal(s.vy,0);assert.equal(s.grounded,true);near(s.stamina,p.staminaMax);
});
test('地上での無入力・逆入力・同方向・Mで速度変化が分かれる',()=>{
 const p=params();p.baseSpeed=9;p.groundFrictionFolded=30;p.groundBrake=40;p.groundCoast=20;
 const samples=[{}, {x:-1}, {x:1}, {x:1,wings:true}].map(input=>{const s=createState(p);s.vx=20;step(s,{...IDLE,...input},p.fixedStep,p);return s.vx;});
 assert.ok(samples[1]<samples[0]);assert.ok(samples[0]<samples[2]);near(samples[2],samples[3]);assert.ok(samples[3]>p.baseSpeed);
 const s=createState(p);s.vx=5;step(s,{...IDLE,x:1,wings:true},p.fixedStep,p);near(s.vx,5+p.baseAcceleration*p.fixedStep);
});
test('固定tick列は描画の30/60/144fpsによらず同じ結果になる',()=>{
 const p=params();const results=[30,60,144].map(fps=>{const s=flying(p);let acc=0;for(let frame=0;frame<fps*2;frame++){acc+=1/fps;while(acc+1e-10>=p.fixedStep){step(s,{...IDLE,wings:true},p.fixedStep,p);acc-=p.fixedStep;}}return s;});
 near(results[0].x,results[1].x);near(results[0].y,results[2].y);
});
test('高速で境界を超えても全ての面で部屋内へ補正',()=>{
 const p=params();for(const [x,y,vx,vy] of [[-10,10,-20,0],[80,10,20,0],[20,-10,0,-20],[20,80,0,20]]){
 const s=flying(p,vx,vy);s.x=x;s.y=y;resolveCollisions(s,p,false);
 assert.ok(s.x>=p.bodyWidth/2&&s.x<=p.roomWidth-p.bodyWidth/2);assert.ok(s.y>=p.bodyHeight/2&&s.y<=p.roomHeight-p.bodyHeight/2);}
});
test('KeyboardはSpace長押し・repeatを再発火せず、blurで保留入力も解除',async()=>{
 const win=new EventTarget(),doc=new EventTarget();globalThis.window=win;globalThis.document=doc;
 const { Keyboard }=await import('../src/input/keyboard.ts');const k=new Keyboard();
 const key=(type,repeat=false)=>{const e=new Event(type,{cancelable:true});Object.assign(e,{code:KEYS.action[0],repeat});win.dispatchEvent(e);};
 key('keydown');assert.equal(k.read().action,true);assert.equal(k.read().action,false);
 key('keydown',true);assert.equal(k.read().action,false);
 key('keydown');assert.equal(k.read().action,false);
 key('keyup');key('keydown');assert.equal(k.read().action,true);
 key('keyup');key('keydown');win.dispatchEvent(new Event('blur'));assert.equal(k.read().action,false);
});

test('入力表示は斜め・逆方向の同時押しを個別に返し、単発入力を消費しない', async () => {
  const win = new EventTarget();
  const doc = new EventTarget();
  globalThis.window = win;
  globalThis.document = doc;
  const { Keyboard } = await import('../src/input/keyboard.ts');
  const keyboard = new Keyboard();
  const dispatchKey = (type, code) => {
    const event = new Event(type, { cancelable: true });
    Object.assign(event, { code, repeat: false });
    win.dispatchEvent(event);
  };

  for (const action of ['up', 'right', 'wings', 'action']) dispatchKey('keydown', KEYS[action][0]);
  const expected = { left: false, right: true, up: true, down: false, wings: true, action: true, lance: false };
  assert.deepEqual(keyboard.getHeldInput(), expected);
  assert.deepEqual(keyboard.getHeldInput(), expected);
  assert.equal(keyboard.read().action, true);
  assert.equal(keyboard.read().action, false);
  assert.equal(keyboard.getHeldInput().action, true);

  // 返したオブジェクトへの変更も内部の押下状態には影響しない。
  const snapshot = keyboard.getHeldInput();
  snapshot.action = false;
  assert.equal(keyboard.getHeldInput().action, true);

  dispatchKey('keydown', KEYS.left[0]);
  dispatchKey('keydown', KEYS.down[0]);
  assert.deepEqual(keyboard.getHeldInput(), {
    left: true, right: true, up: true, down: true, wings: true, action: true, lance: false,
  });
  const input = keyboard.read();
  assert.equal(input.x, 0);
  assert.equal(input.y, 0);
  dispatchKey('keyup', KEYS.action[0]);
  assert.equal(keyboard.getHeldInput().action, false);
});

test('入力表示はフォーカス喪失・非表示・リセットで全ボタンを解除する', async () => {
  const win = new EventTarget();
  const doc = new EventTarget();
  globalThis.window = win;
  globalThis.document = doc;
  const { Keyboard } = await import('../src/input/keyboard.ts');
  const keyboard = new Keyboard();
  const released = { left: false, right: false, up: false, down: false, wings: false, action: false, lance: false };
  const pressAll = () => {
    for (const code of Object.values(KEYS).flat()) {
      const event = new Event('keydown', { cancelable: true });
      Object.assign(event, { code, repeat: false });
      win.dispatchEvent(event);
    }
  };

  pressAll();
  win.dispatchEvent(new Event('blur'));
  assert.deepEqual(keyboard.getHeldInput(), released);
  assert.equal(keyboard.read().action, false);
  pressAll();
  Object.assign(doc, { hidden: true });
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.deepEqual(keyboard.getHeldInput(), released);
  assert.equal(keyboard.read().action, false);
  pressAll();
  keyboard.clear();
  assert.deepEqual(keyboard.getHeldInput(), released);
  assert.equal(keyboard.read().action, false);
});
// 長押しと着陸の検証では、空中の自動加速などを止めて対象の効果を分離する。
function holdParams() {
  return {
    ...params(), roomWidth: 1000, roomHeight: 100,
    baseSpeed: 9, baseAcceleration: 0, groundCoast: 3, groundBrake: 22,
    groundFrictionFolded: 5, groundFrictionOpen: 2,
    gravity: 16, jumpVelocityFolded: 8, jumpVelocityOpen: 12, jumpHoldMaxTime: 0.25,
    glideGravity: 0, naturalSink: 0, climbCost: 0, airCoast: 0,
    flapImpulse: 5, flapVerticalEffect: 0, flapAccelerationSpeedCap: 50, maxSpeed: 100,
    flapHoldMaxTime: 0.35, flapHoldAcceleration: 30, flapHoldStaminaRate: 30,
    staminaMax: 100, staminaCost: 20, glideRecovery: 0, fallRecovery: 0,
    flapCooldown: 0.5, safeLandingAngle: 18, wingImpactThreshold: 6,
  };
}

test('翼の状態ごとに設定したジャンプ初速度を選ぶ', () => {
  const p = holdParams();
  for (const wings of [false, true]) {
    const s = createState(p);
    step(s, { ...IDLE, wings, action: true }, 0.01, p);
    near(s.vy, wings ? p.jumpVelocityOpen : p.jumpVelocityFolded);
  }
});

test('ジャンプ保持中は重力を保留し、解放したtickから重力が作用する', () => {
  const p = holdParams(), s = createState(p);
  const dt = 0.01;
  step(s, { ...IDLE, action: true, actionHeld: true }, dt, p);
  for (let tick = 0; tick < 4; tick++) step(s, { ...IDLE, actionHeld: true }, dt, p);
  near(s.vy, p.jumpVelocityFolded);
  assert.ok(s.jumpHoldRemaining > 0);
  step(s, IDLE, dt, p);
  near(s.jumpHoldRemaining, 0);
  near(s.vy, p.jumpVelocityFolded - p.gravity * dt);
});

test('ジャンプは最大保持時間で重力を開始し、長押し上限を超えて延長しない', () => {
  const p = holdParams(), s = createState(p);
  const dt = 0.01;
  for (let tick = 0; tick < 25; tick++) {
    step(s, { ...IDLE, action: tick === 0, actionHeld: true }, dt, p);
    near(s.vy, p.jumpVelocityFolded);
  }
  near(s.jumpHoldRemaining, 0);
  step(s, { ...IDLE, actionHeld: true }, dt, p);
  near(s.vy, p.jumpVelocityFolded - p.gravity * dt);
});

test('ジャンプの受付時間がtickの途中で終わる場合、残り時間ぶんの重力を適用する', () => {
  const p = holdParams(); p.jumpHoldMaxTime = 0.025;
  const s = createState(p);
  step(s, { ...IDLE, action: true, actionHeld: true }, 0.01, p);
  step(s, { ...IDLE, actionHeld: true }, 0.01, p);
  step(s, { ...IDLE, actionHeld: true }, 0.01, p);
  near(s.jumpHoldRemaining, 0);
  near(s.vy, p.jumpVelocityFolded - p.gravity * 0.005);
});

test('翼展開ジャンプの保持中は自然降下を保留し、同じ長押しから羽ばたきを発動しない', () => {
  const p = holdParams(); p.glideGravity = 1.8; p.naturalSink = 2;
  const s = createState(p);
  step(s, { ...IDLE, wings: true, action: true, actionHeld: true }, 0.01, p);
  for (let tick = 0; tick < 9; tick++) step(s, { ...IDLE, wings: true, actionHeld: true }, 0.01, p);
  near(s.sink, 0);
  near(s.stamina, p.staminaMax);
  near(s.flapHoldRemaining, 0);
  assert.equal(s.lastAction, 'ジャンプ');
  step(s, { ...IDLE, wings: true }, 0.01, p);
  assert.ok(s.sink > 0);
  step(s, { ...IDLE, wings: true, action: true, actionHeld: true }, 0.01, p);
  assert.equal(s.lastAction, '羽ばたき');
  assert.ok(s.flapHoldRemaining > 0);
});

test('長押しジャンプは短押しより高くなり、天井接触で保持を終了する', () => {
  const p = holdParams();
  const short = createState(p), long = createState(p);
  for (let tick = 0; tick < 40; tick++) {
    step(short, { ...IDLE, action: tick === 0, actionHeld: tick < 2 }, 0.01, p);
    step(long, { ...IDLE, action: tick === 0, actionHeld: true }, 0.01, p);
  }
  assert.ok(long.y > short.y);
  p.foldImpactThreshold = 1000;
  long.y = p.roomHeight - p.bodyHeight / 2 - 0.001;
  long.vy = 8;
  long.jumpHoldRemaining = 0.2;
  step(long, { ...IDLE, actionHeld: true }, 0.01, p);
  near(long.jumpHoldRemaining, 0);
  near(long.vy, 0);
  step(long, { ...IDLE, actionHeld: true }, 0.01, p);
  assert.ok(long.vy < 0);
});

test('羽ばたきは開始時の推進力に長押し時間ぶんの加速・消費を加える', () => {
  const p = holdParams(), s = flying(p, 9);
  const dt = 0.01;
  for (let tick = 0; tick < 10; tick++) {
    step(s, { ...IDLE, wings: true, x: 1, action: tick === 0, actionHeld: true }, dt, p);
  }
  near(Math.hypot(s.vx, s.vy), 9 + p.flapImpulse + p.flapHoldAcceleration * 0.1);
  near(s.stamina, p.staminaMax - p.staminaCost - p.flapHoldStaminaRate * 0.1);
  near(s.cooldown, 0);
  step(s, { ...IDLE, wings: true, x: 1 }, dt, p);
  near(s.flapHoldRemaining, 0);
  near(s.cooldown, p.flapCooldown);
  const speedAtRelease = Math.hypot(s.vx, s.vy);
  step(s, { ...IDLE, wings: true, x: 1, actionHeld: true }, dt, p);
  near(Math.hypot(s.vx, s.vy), speedAtRelease);
});

test('羽ばたきは上限時間で終了し、その後も押し続けるだけでは再発動しない', () => {
  const p = holdParams(), s = flying(p, 9);
  for (let tick = 0; tick < 35; tick++) {
    step(s, { ...IDLE, wings: true, x: 1, action: tick === 0, actionHeld: true }, 0.01, p);
  }
  near(s.flapHoldRemaining, 0);
  near(s.cooldown, p.flapCooldown);
  const expectedSpeed = 9 + p.flapImpulse + p.flapHoldAcceleration * p.flapHoldMaxTime;
  near(Math.hypot(s.vx, s.vy), expectedSpeed);
  near(s.stamina, p.staminaMax - p.staminaCost - p.flapHoldStaminaRate * p.flapHoldMaxTime);
  for (let tick = 0; tick < 100; tick++) step(s, { ...IDLE, wings: true, x: 1, actionHeld: true }, 0.01, p);
  near(Math.hypot(s.vx, s.vy), expectedSpeed);
  near(s.cooldown, 0);
  step(s, { ...IDLE, wings: true, x: 1 }, 0.01, p);
  step(s, { ...IDLE, wings: true, x: 1, action: true, actionHeld: true }, 0.01, p);
  assert.ok(s.flapHoldRemaining > 0);
  assert.ok(Math.hypot(s.vx, s.vy) > expectedSpeed);
});

test('羽ばたき継続中は回復を停止し、スタミナが尽きる時点まで消費する', () => {
  const p = holdParams(); p.glideRecovery = 100;
  const s = flying(p, 9);
  s.stamina = p.staminaCost + 1;
  for (let tick = 0; tick < 4; tick++) {
    step(s, { ...IDLE, wings: true, x: 1, action: tick === 0, actionHeld: true }, 0.01, p);
  }
  near(s.stamina, 0);
  near(s.flapHoldRemaining, 0);
  near(Math.hypot(s.vx, s.vy), 9 + p.flapImpulse + p.flapHoldAcceleration / p.flapHoldStaminaRate);
  near(s.cooldown, p.flapCooldown);
});

test('羽ばたきは加速上限を超えて長押しを継続し、解放後に今回の超過分を戻す', () => {
  const p = holdParams(); p.flapAccelerationSpeedCap = 15;
  const s = flying(p, 9);
  for (let tick = 0; tick < 4; tick++) {
    step(s, { ...IDLE, wings: true, x: 1, action: tick === 0, actionHeld: true }, 0.01, p);
  }
  near(Math.hypot(s.vx, s.vy), 15.2);
  assert.ok(s.flapHoldRemaining > 0);
  near(s.stamina, p.staminaMax - p.staminaCost - 1.2);
  step(s, { ...IDLE, wings: true, x: 1 }, 0.01, p);
  near(Math.hypot(s.vx, s.vy), 15.2);
  for (let tick = 0; tick < 50; tick++) step(s, { ...IDLE, wings: true, x: 1 }, 0.01, p);
  near(Math.hypot(s.vx, s.vy), p.flapAccelerationSpeedCap);
  const fast = flying(p, 60);
  step(fast, { ...IDLE, wings: true, x: 1, action: true, actionHeld: true }, 0.01, p);
  near(Math.hypot(fast.vx, fast.vy), 65.3);
  assert.ok(fast.flapHoldRemaining > 0);
  step(fast, { ...IDLE, wings: true, x: 1 }, 0.01, p);
  for (let tick = 0; tick < 50; tick++) step(fast, { ...IDLE, wings: true, x: 1 }, 0.01, p);
  near(Math.hypot(fast.vx, fast.vy), 60);
});

test('単発羽ばたき60→70の超過分を滑走基準30と独立に65へ戻す', () => {
  const p = holdParams();
  p.flapSpeedCap = 30; p.flapAccelerationSpeedCap = 65; p.flapImpulse = 10;
  const s = flying(p, 60);
  step(s, { ...IDLE, wings: true, x: 1, action: true }, 0.1, p);
  const peak = 70;
  p.airCoast = 1.4;
  near(s.vx, peak);
  near(s.cooldown, 0.5);
  for (let tick = 1; tick <= 5; tick++) {
    step(s, { ...IDLE, wings: true, x: 1 }, 0.1, p);
    near(s.vx, peak - (peak - 65) * tick / 5);
  }
  near(s.flapExcess, 0);
  near(s.flapRecoveryRemaining, 0);
  step(s, { ...IDLE, wings: true, x: 1 }, 0.1, p);
  near(s.vx, 65 - p.airCoast * 0.1);
});

test('長押し時間終了後に超過分を回収し、待ち時間終了時の次の羽ばたきを保持する', () => {
  const p = holdParams(); p.flapAccelerationSpeedCap = 15; p.flapCooldown = 0.1;
  const s = flying(p, 9);
  for (let tick = 0; tick < 35; tick++) {
    step(s, { ...IDLE, wings: true, x: 1, action: tick === 0, actionHeld: true }, 0.01, p);
  }
  near(s.vx, 9 + 5 + 30 * 0.35);
  near(s.flapRecoveryRemaining, 0.1);
  step(s, { ...IDLE, wings: true, x: 1, action: true, actionHeld: true }, 0.1, p);
  near(s.vx, 15 + 5 + 30 * 0.1);
  near(s.flapExcess, 8);
  assert.ok(s.flapHoldRemaining > 0);
});

test('羽ばたき前の高速と回収中の急降下加速を保持する', () => {
  const p = holdParams(); p.flapAccelerationSpeedCap = 40; p.diveAcceleration = 8;
  const s = flying(p, 0, -60, -Math.PI / 2);
  s.y = 80;
  step(s, { ...IDLE, wings: true, y: -1, action: true }, 0.1, p);
  near(Math.hypot(s.vx, s.vy), 60.8 + 5);
  for (let tick = 0; tick < 5; tick++) step(s, { ...IDLE, wings: true, y: -1 }, 0.1, p);
  near(Math.hypot(s.vx, s.vy), 60.8 + 8 * 0.5);
});

test('ブレーキで失った超過分を重ねて回収しない', () => {
  const p = holdParams(); p.flapAccelerationSpeedCap = 40; p.airBrake = 20;
  const s = flying(p, 60);
  step(s, { ...IDLE, wings: true, x: 1, action: true }, 0.1, p);
  step(s, { ...IDLE, wings: true, x: -1 }, 0.1, p);
  near(s.vx, 62.4);
  for (let tick = 0; tick < 4; tick++) step(s, { ...IDLE, wings: true, x: 1 }, 0.1, p);
  near(s.vx, 60);
});

test('全体最大速度で切られた加速を回収せず、待ち時間0では即座に回収する', () => {
  const p = holdParams(); p.flapAccelerationSpeedCap = 40; p.flapImpulse = 10;
  const s = flying(p, 95);
  step(s, { ...IDLE, wings: true, x: 1, action: true }, 0.1, p);
  near(s.vx, 100);
  for (let tick = 0; tick < 5; tick++) step(s, { ...IDLE, wings: true, x: 1 }, 0.1, p);
  near(s.vx, 95);
  p.flapCooldown = 0;
  const instant = flying(p, 35);
  step(instant, { ...IDLE, wings: true, x: 1, action: true }, 0.1, p);
  near(instant.vx, 40);
  near(instant.flapExcess, 0);
  near(instant.flapRecoveryRemaining, 0);
});

test('回収時間がtickの途中で終わっても超過分を回収しきる', () => {
  const p = holdParams(); p.flapAccelerationSpeedCap = 40; p.flapImpulse = 10;
  const s = flying(p, 35);
  step(s, { ...IDLE, wings: true, x: 1, action: true }, 0.17, p);
  for (let tick = 0; tick < 3; tick++) step(s, { ...IDLE, wings: true, x: 1 }, 0.17, p);
  near(s.vx, 40);
  near(s.flapRecoveryRemaining, 0);
});

test('壁衝突で失った超過分は回収対象から除き、その後も有限の速度を保つ', () => {
  const p = holdParams(); p.flapAccelerationSpeedCap = 40;
  const s = flying(p, 60);
  step(s, { ...IDLE, wings: true, x: 1, action: true }, 0.01, p);
  s.x = p.roomWidth - p.bodyWidth / 2 - 0.001;
  step(s, { ...IDLE, wings: true, x: 1 }, 0.01, p);
  near(s.vx, 0);
  near(s.flapExcess, 0);
  for (let tick = 0; tick < 50; tick++) step(s, { ...IDLE, wings: true }, 0.01, p);
  assert.ok(Number.isFinite(s.vx) && Number.isFinite(s.vy));
  near(s.flapRecoveryRemaining, 0);
});

test('物理刻みを変えても超過した長押し加速と回収後の速度が一致する', () => {
  const results = [0.01, 0.005].map(dt => {
    const p = holdParams(); p.flapAccelerationSpeedCap = 15;
    const s = flying(p, 9);
    for (let tick = 0; tick < Math.round(p.flapHoldMaxTime / dt); tick++) {
      step(s, { ...IDLE, wings: true, x: 1, action: tick === 0, actionHeld: true }, dt, p);
    }
    const peak = s.vx;
    for (let tick = 0; tick < Math.round(p.flapCooldown / dt); tick++) {
      step(s, { ...IDLE, wings: true, x: 1 }, dt, p);
    }
    return { peak, speed: s.vx, stamina: s.stamina };
  });
  near(results[0].peak, 24.5);
  near(results[0].peak, results[1].peak);
  near(results[0].speed, 15);
  near(results[0].speed, results[1].speed);
  near(results[0].stamina, results[1].stamina);
});

test('翼収納・スタン・着地で長押し羽ばたきを終了する', () => {
  const p = holdParams();
  for (const interruption of ['fold', 'stun', 'land']) {
    const s = flying(p, 9);
    step(s, { ...IDLE, wings: true, x: 1, action: true, actionHeld: true }, 0.01, p);
    assert.ok(s.flapHoldRemaining > 0);
    if (interruption === 'stun') s.stun = 0.2;
    if (interruption === 'land') { s.y = p.bodyHeight / 2 + 0.001; s.vy = -5; }
    step(s, { ...IDLE, wings: interruption !== 'fold', x: 1, actionHeld: true }, 0.01, p);
    near(s.flapHoldRemaining, 0);
    near(s.cooldown, p.flapCooldown);
  }
});

test('後方ブレーキで飛行速度0になると、自然降下が残っていても無料で180度反転する', () => {
  const p = holdParams(); p.airBrake = 25; p.naturalSink = 1.2; p.glideGravity = 1.8; p.baseAcceleration = 7;
  for (const direction of [-1, 1]) {
    const heading = direction < 0 ? Math.PI : 0;
    const s = flying(p, direction * 0.05, -p.naturalSink, heading);
    s.sink = p.naturalSink;
    step(s, { ...IDLE, wings: true, x: -direction }, 0.01, p);
    near(Math.cos(s.heading), -direction);
    near(s.vx, 0);
    assert.ok(s.vy < 0);
    near(s.stamina, p.staminaMax);
    near(s.cooldown, 0);
    near(s.reverseCooldown, 0);
    assert.equal(s.lastAction, '停止による自動反転');
    step(s, { ...IDLE, wings: true, x: -direction }, 0.01, p);
    assert.ok(s.vx * -direction > 0);
  }
});

test('後方入力でも飛行速度が残っている間は自動反転しない', () => {
  const p = holdParams(), s = flying(p, 9);
  step(s, { ...IDLE, wings: true, x: -1 }, 0.01, p);
  near(s.heading, 0);
  assert.ok(s.vx > 0);
});

test('翼展開・収納で個別の地上摩擦を使い、逆入力では地上ブレーキを使う', () => {
  const p = holdParams();
  for (const wings of [false, true]) {
    for (const direction of [-1, 1]) {
      const s = createState(p); s.vx = direction * 20;
      step(s, { ...IDLE, wings }, 0.01, p);
      const friction = wings ? p.groundFrictionOpen : p.groundFrictionFolded;
      near(Math.abs(s.vx), 20 - friction * 0.01);
      s.vx = direction * 20;
      step(s, { ...IDLE, wings, x: -direction }, 0.01, p);
      near(Math.abs(s.vx), 20 - p.groundBrake * 0.01);
    }
  }
});

function landAtSpeed(p, direction, overrides = {}) {
  const s = flying(p, direction * 40, -5, direction < 0 ? Math.PI : 0);
  s.x = p.roomWidth / 2;
  s.y = p.bodyHeight / 2 - 0.01;
  resolveCollisions(s, p, false, { ...IDLE, wings: true, x: direction, ...overrides });
  return s;
}

test('非スタンの翼展開着陸後、同方向入力を続けると左右とも進入水平速度を維持する', () => {
  const p = holdParams();
  // 安全着陸角度より深いが、スタン閾値未満の着陸にも速度維持を適用。
  p.safeLandingAngle = 1;
  for (const direction of [-1, 1]) {
    const s = landAtSpeed(p, direction);
    near(s.vx, direction * 40);
    near(s.stun, 0);
    assert.equal(s.landingMomentum, true);
    for (let tick = 0; tick < 120; tick++) step(s, { ...IDLE, wings: true, x: direction }, p.fixedStep, p);
    near(s.vx, direction * 40);
  }
});

test('着陸の速度維持は無入力・逆入力・翼収納でそれぞれ減速へ移る', () => {
  const p = holdParams();
  const neutral = landAtSpeed(p, 1);
  step(neutral, { ...IDLE, wings: true }, 0.01, p);
  near(neutral.vx, 40 - p.groundFrictionOpen * 0.01);
  const reverse = landAtSpeed(p, 1);
  step(reverse, { ...IDLE, wings: true, x: -1 }, 0.01, p);
  near(reverse.vx, 40 - p.groundBrake * 0.01);
  const folded = landAtSpeed(p, 1);
  step(folded, IDLE, 0.01, p);
  near(folded.vx, 40 - p.groundFrictionFolded * 0.01);
  assert.equal(folded.landingMomentum, false);
});

test('スタン着陸では速度維持を適用せず、床と壁の同時接触でも壁を貫通しない', () => {
  const p = holdParams(); p.safeLandingAngle = 1; p.wingImpactThreshold = 1;
  const stunned = landAtSpeed(p, 1);
  assert.ok(stunned.stun > 0);
  assert.ok(stunned.vx < 40);
  assert.equal(stunned.landingMomentum, false);
  p.wingImpactThreshold = 1000;
  const corner = flying(p, 40, -5);
  corner.x = p.roomWidth + 1; corner.y = 0;
  resolveCollisions(corner, p, false, { ...IDLE, wings: true, x: 1 });
  near(corner.x, p.roomWidth - p.bodyWidth / 2);
  near(corner.vx, 0);
  assert.equal(corner.landingMomentum, false);
});

test('実際のstep経由で着陸した速度を、続く地上移動で保持する', () => {
  const p = holdParams(), s = flying(p, 40, -5);
  s.x = p.roomWidth / 2;
  s.y = p.bodyHeight / 2 + 0.001;
  step(s, { ...IDLE, wings: true, x: 1 }, 0.01, p);
  assert.equal(s.grounded, true);
  assert.equal(s.landingMomentum, true);
  const landingSpeed = s.vx;
  for (let tick = 0; tick < 100; tick++) step(s, { ...IDLE, wings: true, x: 1 }, 0.01, p);
  near(s.vx, landingSpeed);
});

test('物理刻みを変えても長押し羽ばたきの総加速・消費は一致する', () => {
  const p = holdParams();
  const results = [0.01, 1 / 120].map(dt => {
    const s = flying(p, 9);
    const count = Math.round(p.flapHoldMaxTime / dt);
    for (let tick = 0; tick < count; tick++) step(s, { ...IDLE, wings: true, x: 1, action: tick === 0, actionHeld: true }, dt, p);
    return s;
  });
  near(results[0].vx, results[1].vx);
  near(results[0].stamina, results[1].stamina);
  near(results[0].flapHoldRemaining, 0);
  near(results[1].flapHoldRemaining, 0);
});
test('着陸速度が基準速度ちょうどなら維持し、基準未満なら走行へ加速する', () => {
  const p = holdParams(); p.baseAcceleration = 7;
  for (const speed of [p.baseSpeed / 2, p.baseSpeed]) {
    for (const direction of [-1, 1]) {
      const s = flying(p, direction * speed, -0.1, direction < 0 ? Math.PI : 0);
      s.y = p.bodyHeight / 2 - 0.001;
      resolveCollisions(s, p, false, { ...IDLE, wings: true, x: direction });
      assert.equal(s.landingMomentum, speed >= p.baseSpeed);
      step(s, { ...IDLE, wings: true, x: direction }, 0.01, p);
      const expected = speed >= p.baseSpeed ? speed : speed + p.baseAcceleration * 0.01;
      near(Math.abs(s.vx), expected);
    }
  }
});
