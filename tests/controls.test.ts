import test from 'node:test';
import assert from 'node:assert/strict';
import { GAMEPAD } from '../src/config/gamepad.ts';
import { KEYS } from '../src/config/keys.ts';
import { GamepadInput } from '../src/input/gamepad.ts';
import { Controls } from '../src/input/controls.ts';
import { Keyboard } from '../src/input/keyboard.ts';
import { IDLE, createState, step } from '../src/simulation/world.ts';
import { PARAMETERS } from '../src/config/parameters.ts';

const released = { left: false, right: false, up: false, down: false, wings: false, action: false, lance: false };
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9);

function makePad(index = 0) {
  return {
    index, id: 'F310 test device', mapping: 'standard', connected: true,
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false })),
    axes: [0, 0, 0, 0],
  };
}

function setButton(pad, index, pressed) {
  Object.assign(pad.buttons[index], { pressed, value: Number(pressed) });
}

function makeControls() {
  const win = new EventTarget();
  const doc = new EventTarget();
  Object.assign(doc, { hidden: false, hasFocus: () => true });
  globalThis.window = win;
  globalThis.document = doc;
  const pad = makePad();
  let pads = [pad];
  const gamepad = new GamepadInput(() => pads);
  const keyboard = new Keyboard();
  const controls = new Controls(keyboard, gamepad);
  controls.poll();
  const key = (type, action, repeat = false) => {
    const event = new Event(type, { cancelable: true });
    Object.assign(event, { code: KEYS[action][0], repeat });
    win.dispatchEvent(event);
  };
  return { controls, gamepad, pad, win, doc, key, setPads: value => { pads = value; } };
}

test('F310は十字キーの左下とX・Aを同時に読み取る', () => {
  const pad = makePad();
  const input = new GamepadInput(() => [null, pad]);
  input.poll();
  for (const button of [14, 13, 2, 0]) setButton(pad, button, true);
  input.poll();
  assert.deepEqual(input.getHeldInput(), { ...released, left: true, down: true, wings: true, action: true });
  const state = input.read();
  near(state.x, -Math.SQRT1_2);
  near(state.y, -Math.SQRT1_2);
  assert.equal(state.wings, true);
  assert.equal(state.action, true);
});

test('左スティックは上下をゲーム座標へ反転し、遊びの内側を無視する', () => {
  const pad = makePad();
  const input = new GamepadInput(() => [pad]);
  input.poll();
  pad.axes[0] = 0.1;
  pad.axes[1] = -0.1;
  input.poll();
  assert.deepEqual(input.read(), IDLE);
  pad.axes[0] = -0.8;
  pad.axes[1] = 0.8;
  input.poll();
  near(input.read().y, -Math.SQRT1_2);
  assert.equal(input.getHeldInput().left, true);
  assert.equal(input.getHeldInput().down, true);
  pad.axes[1] = -0.8;
  input.poll();
  assert.equal(input.getHeldInput().up, true);
});

test('十字キー入力をスティックより優先し、逆方向の同時押しも表示する', () => {
  const pad = makePad();
  const input = new GamepadInput(() => [pad]);
  pad.axes[0] = 1;
  pad.axes[1] = 1;
  setButton(pad, 14, true);
  setButton(pad, 15, true);
  input.poll();
  assert.deepEqual(input.read(), IDLE);
  assert.equal(input.getHeldInput().left, true);
  assert.equal(input.getHeldInput().right, true);
});

test('A長押しと複数の物理tickで単発イベントを再発火しない', () => {
  const pad = makePad();
  const input = new GamepadInput(() => [pad]);
  input.poll();
  setButton(pad, 0, true);
  input.poll();
  // 複数描画フレームの後でも、まだ消費していない押下を保持する。
  input.poll();
  assert.equal(input.getHeldInput().action, true);
  assert.equal(input.read().action, true);
  assert.equal(input.read().action, false);
  input.poll();
  assert.equal(input.read().action, false);
  assert.equal(input.getHeldInput().action, true);
  setButton(pad, 0, false);
  input.poll();
  setButton(pad, 0, true);
  input.poll();
  assert.equal(input.read().action, true);
});

test('切断時に全入力を解除し、Aを押したままの再接続で発火しない', () => {
  const pad = makePad();
  let pads = [pad];
  const input = new GamepadInput(() => pads);
  input.poll();
  setButton(pad, 0, true);
  setButton(pad, 2, true);
  input.poll();
  pads = [];
  input.poll();
  assert.deepEqual(input.getHeldInput(), released);
  assert.deepEqual(input.read(), IDLE);
  pads = [pad];
  input.poll();
  assert.equal(input.getHeldInput().action, true);
  assert.equal(input.read().action, false);
  assert.equal(input.read().actionHeld, false);
  setButton(pad, 0, false);
  input.poll();
  setButton(pad, 0, true);
  input.poll();
  assert.equal(input.read().action, true);
});

test('API未対応・取得失敗・非標準マッピングでも中立入力を返す', () => {
  const pad = makePad();
  pad.mapping = '';
  const nonstandard = new GamepadInput(() => [pad]);
  nonstandard.poll();
  assert.match(nonstandard.status, /X側/);
  assert.deepEqual(nonstandard.read(), IDLE);
  const unsupported = new GamepadInput(() => null);
  unsupported.poll();
  assert.deepEqual(unsupported.read(), IDLE);
  const failed = new GamepadInput(() => { throw new Error('unavailable'); });
  failed.poll();
  assert.deepEqual(failed.read(), IDLE);
  assert.match(failed.status, /失敗/);
});

test('ボタンのアナログ値と設定した遊び・割り当てを使用する', () => {
  const pad = makePad();
  const config = { ...GAMEPAD, deadzone: 0.8, buttons: { ...GAMEPAD.buttons, wings: 4, action: 5 } };
  const input = new GamepadInput(() => [pad], config);
  input.poll();
  pad.axes[0] = 0.6;
  pad.buttons[4].value = 0.6;
  input.poll();
  assert.deepEqual(input.read(), { ...IDLE, wings: true });
  setButton(pad, 5, true);
  input.poll();
  assert.equal(input.read().action, true);
});

test('キーボードとゲームパッドの方向を切り替え、同時入力時はキーボードを優先する', () => {
  const { controls, pad, key } = makeControls();
  pad.axes[0] = -1;
  controls.poll();
  assert.equal(controls.read().x, -1);
  key('keydown', 'right');
  assert.equal(controls.read().x, 1);
  assert.equal(controls.getHeldInput().left, true);
  assert.equal(controls.getHeldInput().right, true);
  key('keyup', 'right');
  assert.equal(controls.read().x, -1);
});

test('キーボードとゲームパッドのボタンを併用できる', () => {
  const { controls, pad, key } = makeControls();
  setButton(pad, 2, true);
  controls.poll();
  key('keydown', 'action');
  assert.deepEqual(controls.read(), { ...IDLE, wings: true, action: true, actionHeld: true });
  assert.equal(controls.read().action, false);
  key('keyup', 'action');
  setButton(pad, 0, true);
  controls.poll();
  assert.equal(controls.read().action, true);
  assert.equal(controls.read().action, false);
  key('keydown', 'wings');
  setButton(pad, 2, false);
  controls.poll();
  assert.equal(controls.read().wings, true);
});

test('フォーカス喪失・非表示・リセットで入力を解除し、復帰時のA長押しは再発火しない', () => {
  const { controls, pad, win, doc, key } = makeControls();
  key('keydown', 'left');
  setButton(pad, 0, true);
  setButton(pad, 2, true);
  controls.poll();
  win.dispatchEvent(new Event('blur'));
  assert.deepEqual(controls.getHeldInput(), released);
  assert.deepEqual(controls.read(), { ...IDLE, lanceInterrupted: true });
  win.dispatchEvent(new Event('focus'));
  controls.poll();
  assert.equal(controls.read().action, false);
  assert.equal(controls.getHeldInput().wings, true);
  Object.assign(doc, { hidden: true });
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.deepEqual(controls.getHeldInput(), released);
  assert.deepEqual(controls.read(), { ...IDLE, lanceInterrupted: true });
  Object.assign(doc, { hidden: false });
  controls.poll();
  assert.equal(controls.read().action, false);
  controls.clear();
  assert.deepEqual(controls.getHeldInput(), released);
});

test('ゲームパッドのX・左下・Aで羽ばたきを開始し、保持中は毎秒消費で継続する', () => {
  const { controls, pad } = makeControls();
  const p = { ...PARAMETERS };
  const state = createState(p);
  Object.assign(state, { x: p.roomWidth / 2, y: p.roomHeight / 2, vx: -9, vy: 0, heading: Math.PI, mode: 'glide', grounded: false });
  for (const button of [2, 14, 13, 0]) setButton(pad, button, true);
  controls.poll();
  step(state, controls.read(), p.fixedStep, p);
  assert.equal(state.lastAction, '羽ばたき');
  assert.ok(state.vx < 0 && state.vy < 0);
  const afterFirst = state.stamina;
  controls.poll();
  step(state, controls.read(), p.fixedStep, p);
  near(afterFirst - state.stamina, p.flapHoldStaminaRate * p.fixedStep);
  assert.equal(state.lastAction, '羽ばたき');
});

test('Spaceの新規押下と保持・解放を区別し、キーリピートで再発火しない', () => {
  const { controls, key } = makeControls();
  key('keydown', 'action');
  assert.equal(controls.read().action, true);
  assert.equal(controls.read().actionHeld, true);
  key('keydown', 'action', true);
  const held = controls.read();
  assert.equal(held.action, false);
  assert.equal(held.actionHeld, true);
  key('keyup', 'action');
  assert.equal(controls.read().actionHeld, false);
});

test('フォーカス復帰後のキーリピートとパッドA保持で長押し効果を再開しない', () => {
  const { controls, pad, win, key } = makeControls();
  key('keydown', 'action');
  setButton(pad, 0, true);
  controls.poll();
  assert.equal(controls.read().actionHeld, true);
  win.dispatchEvent(new Event('blur'));
  win.dispatchEvent(new Event('focus'));
  key('keydown', 'action', true);
  controls.poll();
  assert.equal(controls.getHeldInput().action, true);
  const resumed = controls.read();
  assert.equal(resumed.action, false);
  assert.equal(resumed.actionHeld, false);
  key('keyup', 'action');
  setButton(pad, 0, false);
  controls.poll();
  key('keydown', 'action');
  assert.equal(controls.read().actionHeld, true);
});

test('Aの新規押下と保持・解放を区別し、切断時は保持も解除する', () => {
  const { controls, pad, setPads } = makeControls();
  setButton(pad, 0, true);
  controls.poll();
  const first = controls.read();
  assert.equal(first.action, true);
  assert.equal(first.actionHeld, true);
  assert.equal(controls.read().action, false);
  assert.equal(controls.read().actionHeld, true);
  setButton(pad, 0, false);
  controls.poll();
  assert.equal(controls.read().actionHeld, false);
  setButton(pad, 0, true);
  controls.poll();
  setPads([]);
  controls.poll();
  assert.equal(controls.read().actionHeld, false);
});
test('キーボード・F310の両方でジャンプ保持と解放を物理処理まで伝える', () => {
  for (const source of ['keyboard', 'gamepad']) {
    const { controls, pad, key } = makeControls();
    const p = { ...PARAMETERS };
    const state = createState(p);
    if (source === 'keyboard') key('keydown', 'action');
    else setButton(pad, 0, true);
    controls.poll();
    for (let tick = 0; tick < 5; tick++) step(state, controls.read(), 0.01, p);
    near(state.vy, p.jumpVelocityFolded);
    assert.ok(state.jumpHoldRemaining > 0);
    if (source === 'keyboard') key('keyup', 'action');
    else setButton(pad, 0, false);
    controls.poll();
    step(state, controls.read(), 0.01, p);
    near(state.jumpHoldRemaining, 0);
    near(state.vy, p.jumpVelocityFolded - p.gravity * 0.01);
    near(state.flapHoldRemaining, 0);
  }
});

test('NとRBは新規押下だけランスを送信し、保持・repeatでは再発動しない', () => {
  for (const source of ['keyboard','gamepad']) {
    const {controls,pad,key}=makeControls();
    const press=()=>source==='keyboard'?key('keydown','lance'):setButton(pad,GAMEPAD.buttons.lance,true);
    const release=()=>source==='keyboard'?key('keyup','lance'):setButton(pad,GAMEPAD.buttons.lance,false);
    press();controls.poll();controls.poll();
    assert.equal(controls.getHeldInput().lance,true);
    assert.equal(controls.read().lance,true);assert.equal(controls.read().lance,undefined);
    if(source==='keyboard') key('keydown','lance',true);
    controls.poll();assert.equal(controls.read().lance,undefined);
    release();controls.poll();press();controls.poll();assert.equal(controls.read().lance,true);
  }
});
test('RB押下のまま接続・切断・フォーカス復帰してもランスを発動しない', () => {
  const {controls,pad,setPads,win}=makeControls();
  setButton(pad,GAMEPAD.buttons.lance,true);controls.poll();
  setPads([]);controls.poll();assert.equal(controls.read().lance,undefined);
  assert.equal(controls.getHeldInput().lance,false);
  setPads([pad]);controls.poll();assert.equal(controls.read().lance,undefined);
  setButton(pad,GAMEPAD.buttons.lance,false);controls.poll();
  setButton(pad,GAMEPAD.buttons.lance,true);controls.poll();assert.equal(controls.read().lance,true);
  win.dispatchEvent(new Event('blur'));win.dispatchEvent(new Event('focus'));controls.poll();
  assert.equal(controls.read().lance,undefined);
});
test('Nの保留入力はblur・非表示・clearで解除される', () => {
  const {controls,key,win,doc}=makeControls();
  key('keydown','lance');win.dispatchEvent(new Event('blur'));
  win.dispatchEvent(new Event('focus'));assert.equal(controls.read().lance,undefined);
  key('keydown','lance',true);assert.equal(controls.read().lance,undefined);
  key('keyup','lance');key('keydown','lance');
  Object.assign(doc,{hidden:true});doc.dispatchEvent(new Event('visibilitychange'));
  Object.assign(doc,{hidden:false});assert.equal(controls.read().lance,undefined);
  key('keydown','lance');controls.clear();assert.equal(controls.read().lance,undefined);
});
test('ランスのゲームパッドボタン番号を設定から変更できる', () => {
  const pad=makePad();
  const input=new GamepadInput(()=>[pad],{...GAMEPAD,buttons:{...GAMEPAD.buttons,lance:4}});
  input.poll();setButton(pad,4,true);input.poll();assert.equal(input.read().lance,true);
  assert.equal(input.read().lance,undefined);
});

test('短押しの解放と操作中の切断・フォーカス喪失を区別する', () => {
  const {controls,pad,key,setPads,win}=makeControls();
  key('keydown','lance');key('keyup','lance');
  const tap=controls.read();
  assert.equal(tap.lanceSource,'keyboard');
  assert.equal(tap.lanceKeyReleased,true);
  assert.equal(controls.read().lanceKeyReleased,undefined);
  setButton(pad,GAMEPAD.buttons.lance,true);controls.poll();
  assert.equal(controls.read().lanceSource,'gamepad');
  setButton(pad,GAMEPAD.buttons.lance,false);controls.poll();
  assert.equal(controls.read().lancePadReleased,true);
  setButton(pad,GAMEPAD.buttons.lance,true);controls.poll();controls.read();
  setPads([]);controls.poll();
  const disconnected=controls.read();
  assert.equal(disconnected.lancePadInterrupted,true);
  assert.equal(disconnected.lancePadReleased,undefined);
  key('keydown','lance');controls.read();
  win.dispatchEvent(new Event('blur'));key('keyup','lance');
  const blurred=controls.read();
  assert.equal(blurred.lanceInterrupted,true);
  assert.equal(blurred.lanceKeyReleased,undefined);
});
