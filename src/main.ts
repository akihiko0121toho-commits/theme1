import './style.css';
import { PARAMETERS } from './config/parameters.ts';
import { FACTORY_LAYOUT, FACTORY_SOLIDS, PLAYTEST_COMBAT, PLAYTEST_PARAMETERS } from './config/playtest.ts';
import { KEYS } from './config/keys.ts';
import type { HeldInput } from './input/keyboard.ts';
import { Controls } from './input/controls.ts';
import { createState } from './simulation/world.ts';
import { createCombat, createGate, stepCombat } from './simulation/combat.ts';
import { COMBAT } from './config/combat.ts';
import { FlightScene } from './render/scene.ts';
import { clamp } from './simulation/math.ts';
import { advanceFactory, createFactoryActivity } from './simulation/factory.ts';
import { nextLesson, TUTORIAL_LESSONS } from './simulation/tutorial.ts';

const host = document.querySelector<HTMLElement>('#viewport')!;
const isPlaytest = document.body.dataset.scene === 'factory';
const p = isPlaytest ? PLAYTEST_PARAMETERS : PARAMETERS;
const terrain = isPlaytest ? FACTORY_SOLIDS : undefined;
const combatConfig = isPlaytest ? PLAYTEST_COMBAT : COMBAT;
const debug = document.querySelector<HTMLElement>('#debug')!;
const error = document.querySelector<HTMLElement>('#error')!;
const hud = document.querySelector<HTMLElement>('#play-hud')!;
const speedDisplay = document.querySelector<HTMLElement>('#speed-display')!;
const speedGauge = document.querySelector<HTMLElement>('#speed-gauge')!;
const speedFill = document.querySelector<HTMLElement>('#speed-fill')!;
const speedValue = document.querySelector<HTMLElement>('#speed-value')!;
const inputDisplay = document.querySelector<HTMLElement>('#input-display')!;
const gamepadStatus = document.querySelector<HTMLElement>('#gamepad-status')!;
const inputIndicators = Array.from(inputDisplay.querySelectorAll<HTMLElement>('[data-input]'), element => ({
  element,
  input: element.dataset.input as keyof HeldInput,
  label: element.getAttribute('aria-label')!,
}));
const labels = { ground: '地上', glide: '滑空', folding: '翼収納中', fall: '落下', stun: 'スタン' };
try {
  const view = new FlightScene(host, p, isPlaytest);
  const controls = new Controls();
  const minimapRoom = document.querySelector<HTMLElement>('#minimap-room')!;
  const minimapRolo = document.querySelector<HTMLElement>('#minimap-rolo')!;
  const minimapGate = document.querySelector<HTMLElement>('#minimap-gate')!;
  const tutorial = document.querySelector<HTMLElement>('#flight-tutorial');
  let lesson = 0;
  let displayedLesson = -1;
  let factory = isPlaytest ? createFactoryActivity() : undefined;
  const start = () => {
    const player = createState(p);
    if (isPlaytest) player.x = FACTORY_LAYOUT.spawnX;
    return player;
  };
  minimapRoom.style.aspectRatio = String(p.roomWidth / p.roomHeight);
  for (const solid of terrain ?? []) {
    const marker = document.createElement('span');
    marker.className = 'minimap-solid';
    marker.style.left = (solid.x - solid.width / 2) / p.roomWidth * 100 + '%';
    marker.style.bottom = (solid.y - solid.height / 2) / p.roomHeight * 100 + '%';
    marker.style.width = solid.width / p.roomWidth * 100 + '%';
    marker.style.height = solid.height / p.roomHeight * 100 + '%';
    minimapRoom.prepend(marker);
  }
  if (isPlaytest) {
    const { rail, catapult, rings } = FACTORY_LAYOUT;
    for (const [x, y, kind] of [[rail.x, 1, 'rail'], [catapult.x, 1, 'catapult'],
      ...rings.map(ring => [ring.x, ring.y, 'ring'] as const)] as const) {
      const mark = document.createElement('span');
      mark.className = 'minimap-equipment ' + kind;
      mark.style.left = x / p.roomWidth * 100 + '%';
      mark.style.bottom = y / p.roomHeight * 100 + '%';
      minimapRoom.insertBefore(mark, minimapRolo);
    }
  }
  let state = start(), previous = performance.now(), accumulator = 0;
  let combat = createCombat(p, combatConfig);
  debug.hidden = !p.debug;
  hud.hidden = !p.showSpeedGauge && !p.showInputDisplay;
  speedDisplay.hidden = !p.showSpeedGauge;
  inputDisplay.hidden = !p.showInputDisplay;
  speedGauge.setAttribute('aria-valuemax', String(p.maxSpeed));
  document.querySelector<HTMLElement>('#speed-limit')!.textContent = String(p.maxSpeed);
  // X・Aに併記する実キー名も、キー設定から取得する。
  for (const action of ['wings', 'action', 'lance'] as const) {
    document.querySelector<HTMLElement>('[data-key-label="' + action + '"]')!.textContent =
      KEYS[action].map(code => code.replace(/^Key/, '')).join(' / ');
  }
  const movementKeys = [KEYS.up, KEYS.left, KEYS.down, KEYS.right]
    .map(keys => keys.map(code => code.replace(/^Key/, '')).join('/')).join(' ');
  if (!isPlaytest) document.querySelector<HTMLElement>('#controls-help')!.textContent =
    movementKeys + ' 移動方向　' + KEYS.wings.map(code => code.replace(/^Key/, '')).join('/') +
    ' 長押しで走行・翼展開　' + KEYS.action.join('/') +
    ' 押す長さでジャンプ・羽ばたき調整（羽ばたき開始時に体当たり）　' + KEYS.lance.map(code => code.replace(/^Key/, '')).join('/') + ' / RB：押して溜め、離して射出　｜ F310：十字キー・左スティック / X / A（背面X）';
  document.querySelector<HTMLButtonElement>('#reset')!.addEventListener('click', () => {
    state = start(); combat = createCombat(p, combatConfig); controls.clear(); accumulator = 0;
    if (factory) factory = createFactoryActivity();
    lesson = 0;
    view.resetCamera();
  });
  document.querySelector<HTMLButtonElement>('#restore-gate')!.addEventListener('click', () => {
    combat.gate=createGate(p, combatConfig); combat.ramHit=true; combat.shotHit=true;
  });
  const staminaGauge=document.querySelector<HTMLElement>('#stamina-gauge')!;
  const staminaValue=document.querySelector<HTMLElement>('#stamina-value')!;
  const staminaFill=document.querySelector<HTMLElement>('#stamina-fill')!;
  const combatStatus=document.querySelector<HTMLElement>('#combat-status')!;
  staminaGauge.setAttribute('aria-valuemax',String(p.staminaMax));
  document.addEventListener('visibilitychange', () => { previous = performance.now(); accumulator = 0; });
  function frame(now: number) {
    controls.poll();
    const dt = document.hidden ? 0 : Math.min((now - previous) / 1000, p.maxFrameTime);
    previous = now; accumulator += dt;
    while (accumulator >= p.fixedStep) {
      const previousTurn = state.lastAirTurn;
      const input = controls.read();
      const before = factory ? { x: state.x, y: state.y, grounded: state.grounded, flapSerial: state.flapSerial } : undefined;
      const wasIdle = combat.phase === 'idle';
      stepCombat(state, combat, input, p.fixedStep, p, combatConfig, terrain);
      if (factory && before) {
        advanceFactory(factory, state, before, before.grounded, input, p.fixedStep, p, wasIdle && combat.phase === 'idle');
        if (lesson < TUTORIAL_LESSONS.length) {
          const reversed = state.lastAirTurn !== previousTurn && state.lastAirTurn?.reverse === true;
          lesson = nextLesson(lesson, input, state, before.flapSerial, reversed, p);
        }
      }
      if (state.lastAirTurn && state.lastAirTurn !== previousTurn) view.onAirTurn(state.lastAirTurn);
      accumulator -= p.fixedStep;
    }
    view.draw(state,combat,dt,factory);
    if (tutorial) {
      const message = TUTORIAL_LESSONS[lesson];
      if (displayedLesson !== lesson) {
        displayedLesson = lesson;
        tutorial.hidden = !message;
        if (message) {
          tutorial.querySelector('strong')!.textContent = message[0];
          tutorial.querySelector('[data-keyboard]')!.textContent = message[1];
          tutorial.querySelector('[data-gamepad]')!.textContent = message[2];
        }
      }
      if (message) {
        const point = view.screenPoint(state.x, state.y + p.bodyHeight * 0.72);
        const half = tutorial.offsetWidth / 2 + 8;
        const left = clamp(point.x, half, Math.max(half, host.clientWidth - half));
        tutorial.style.left = left + 'px';
        tutorial.style.top = Math.max(tutorial.offsetHeight + 9, point.y) + 'px';
        tutorial.style.setProperty('--tutorial-pointer', (point.x - left) + 'px');
      }
    }
    minimapRolo.style.left = clamp(state.x / p.roomWidth, 0, 1) * 100 + '%';
    minimapRolo.style.bottom = clamp(state.y / p.roomHeight, 0, 1) * 100 + '%';
    const gate = combat.gate;
    minimapGate.hidden = gate.open;
    if (!gate.open) {
      minimapGate.style.left = gate.x / p.roomWidth * 100 + '%';
      minimapGate.style.bottom = (gate.y - gate.height / 2) / p.roomHeight * 100 + '%';
      minimapGate.style.height = gate.height / p.roomHeight * 100 + '%';
    }
    staminaValue.textContent=state.stamina.toFixed(0)+' / '+p.staminaMax;
    staminaFill.style.transform='scaleX('+(p.staminaMax>0?state.stamina/p.staminaMax:0)+')';
    staminaGauge.setAttribute('aria-valuenow',String(state.stamina));
    combatStatus.textContent = isPlaytest ? labels[state.mode] + ' ｜ ' + combat.message :
      'スタミナ '+state.stamina.toFixed(0)+' / '+p.staminaMax+' ｜ ランス '+combat.phase+' · 待ち '+combat.cooldown.toFixed(2)+'s · 消費 '+COMBAT.lance.staminaCost+' ｜ '+combat.message;
    if (p.showSpeedGauge) {
      const speed = Math.hypot(state.vx, state.vy);
      const ratio = p.maxSpeed > 0 ? Math.min(1, Math.max(0, speed / p.maxSpeed)) : 0;
      speedValue.textContent = speed.toFixed(1);
      speedFill.style.transform = 'scaleX(' + ratio + ')';
      speedGauge.setAttribute('aria-valuenow', String(speed));
    }
    if (p.showInputDisplay) {
      // 両機器が認識した押下状態を表示。Space・Aの単発イベントは消費しない。
      const held = controls.getHeldInput();
      for (const { element, input, label } of inputIndicators) {
        element.classList.toggle('is-held', held[input]);
        element.setAttribute('aria-label', label + (held[input] ? ' 押下中' : ' 未入力'));
      }
      const status = controls.getGamepadStatus();
      if (gamepadStatus.textContent !== status.text) gamepadStatus.textContent = status.text;
      gamepadStatus.title = status.deviceName;
    }
    if (p.debug) {
      const impact = state.lastImpact;
      debug.innerHTML = '<b>' + labels[state.mode] + '</b><dl>' +
        [
          ['速度', Math.hypot(state.vx, state.vy).toFixed(2)],
          ['水平 / 垂直', state.vx.toFixed(2) + ' / ' + state.vy.toFixed(2)],
          ['機首角度', ((state.heading * 180 / Math.PI % 360 + 360) % 360).toFixed(1) + '°'],
          ['スタミナ', state.stamina.toFixed(1) + ' / ' + p.staminaMax],
          ['ジャンプ保持', state.jumpHoldRemaining.toFixed(2) + ' s'],
          ['羽ばたき継続', state.flapHoldRemaining.toFixed(2) + ' s'],
          ['羽ばたき待ち', state.cooldown.toFixed(2) + ' s'],
          ['反転待ち', (p.reverseSharesResources ? state.cooldown : state.reverseCooldown).toFixed(2) + ' s'],
          ['体当たり残り', combat.ramRemaining.toFixed(2)+' s'],
          ['ランス保存速度', Math.hypot(combat.savedVelocity.x,combat.savedVelocity.y).toFixed(2)],
          ['スタン残り', state.stun.toFixed(2) + ' s'],
          ['翼展開率', (state.wing * 100).toFixed(0) + '%'],
          ['直前の動作', state.lastAction],
          ['直前の衝突', impact ? impact.surface + ' / ' + impact.speed.toFixed(1) + ' / ' + impact.angle.toFixed(1) + '°' : '—'],
        ].map(([key,value]) => '<dt>' + key + '</dt><dd>' + value + '</dd>').join('') + '</dl>';
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
} catch (cause) {
  error.hidden = false;
  error.textContent = '3D表示を開始できませんでした。WebGLが利用可能なPCブラウザで開いてください。詳細: ' + String(cause);
  console.error(cause);
}
