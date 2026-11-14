import { GAMEPAD, type GamepadConfig } from '../config/gamepad.ts';
import { normalize } from '../simulation/math.ts';
import { IDLE, type Input } from '../simulation/world.ts';
import type { HeldInput } from './keyboard.ts';

export type GamepadReader = () => readonly (Gamepad | null)[] | null;

function readBrowserGamepads() {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return null;
  return navigator.getGamepads();
}

export class GamepadInput {
  private reader: GamepadReader;
  private config: GamepadConfig;
  private direction = { x: 0, y: 0 };
  private held: HeldInput = { left: false, right: false, up: false, down: false, wings: false, action: false, lance: false };
  private lanceQueued = false;
  private lanceWasHeld = false;
  private lanceAccepted = false;
  private lanceReleased = false;
  private lanceInterrupted = false;
  private queued = false;
  private actionWasHeld = false;
  private actionAccepted = false;
  private deviceKey: string | null = null;
  status = 'F310を接続し、ボタンを押してください';
  deviceName = '';

  constructor(reader: GamepadReader = readBrowserGamepads, config: GamepadConfig = GAMEPAD) {
    this.reader = reader;
    this.config = config;
  }

  clear() {
    this.lanceInterrupted ||= this.lanceAccepted || this.lanceReleased;
    this.lanceAccepted = false;
    this.lanceReleased = false;
    this.direction = { x: 0, y: 0 };
    this.held = { left: false, right: false, up: false, down: false, wings: false, action: false, lance: false };
    this.lanceQueued = false;
    this.lanceWasHeld = false;
    this.queued = false;
    this.actionWasHeld = false;
    this.actionAccepted = false;
    this.deviceKey = null;
    this.deviceName = '';
  }

  // 描画フレームごとに取得し、押下イベントを次の物理tickまで保持する。
  poll() {
    let pads: ReturnType<GamepadReader>;
    try {
      pads = this.reader();
    } catch {
      this.clear();
      this.status = 'ゲームパッドの取得に失敗しました';
      return;
    }
    if (pads === null) {
      this.clear();
      this.status = 'このブラウザではゲームパッドを取得できません';
      return;
    }
    const connected = pads.filter((pad): pad is Gamepad => pad !== null && pad.connected);
    const pad = connected.find(candidate => candidate.mapping === 'standard');
    if (!pad) {
      this.clear();
      this.status = connected.length > 0
        ? 'F310の背面をX側にして再接続してください'
        : 'F310を接続し、ボタンを押してください';
      return;
    }

    const pressed = (index: number) => {
      const button = pad.buttons[index];
      return Boolean(button && (button.pressed || button.value >= this.config.buttonThreshold));
    };
    const buttons = this.config.buttons;
    const dpad = {
      left: pressed(buttons.left), right: pressed(buttons.right),
      up: pressed(buttons.up), down: pressed(buttons.down),
    };
    const usingDpad = Object.values(dpad).some(Boolean);
    const stickX = pad.axes[this.config.axes.horizontal] ?? 0;
    const stickY = -(pad.axes[this.config.axes.vertical] ?? 0);
    // 十字キーを操作中は十字キーを優先し、スティックの微小な揺れを混ぜない。
    if (usingDpad) {
      this.direction = normalize(Number(dpad.right) - Number(dpad.left), Number(dpad.up) - Number(dpad.down));
    } else if (Math.hypot(stickX, stickY) > this.config.deadzone) {
      this.direction = normalize(stickX, stickY);
    } else {
      this.direction = { x: 0, y: 0 };
    }
    this.held = {
      left: usingDpad ? dpad.left : this.direction.x < 0,
      right: usingDpad ? dpad.right : this.direction.x > 0,
      up: usingDpad ? dpad.up : this.direction.y > 0,
      down: usingDpad ? dpad.down : this.direction.y < 0,
      wings: pressed(buttons.wings),
      action: pressed(buttons.action),
      lance: pressed(buttons.lance),
    };

    const key = pad.index + ':' + pad.id;
    if (this.deviceKey !== key) {
      this.lanceInterrupted ||= this.lanceAccepted || this.lanceReleased;
      this.lanceAccepted = false;
      this.lanceReleased = false;
      // 接続・再接続・フォーカス復帰時に、押したままのAから意図しないジャンプを発生させない。
      this.queued = false;
      this.actionAccepted = false;
      this.lanceQueued = false;
    } else if (this.held.action && !this.actionWasHeld) {
      this.queued = true;
      this.actionAccepted = true;
    }
    if (!this.held.action) this.actionAccepted = false;
    if (this.deviceKey === key && this.held.lance && !this.lanceWasHeld) {
      this.lanceQueued = true;
      this.lanceAccepted = true;
    }
    if (!this.held.lance && this.lanceAccepted) {
      this.lanceReleased = true;
      this.lanceAccepted = false;
    }
    this.lanceWasHeld = this.held.lance;
    this.actionWasHeld = this.held.action;
    this.deviceKey = key;
    this.deviceName = pad.id;
    this.status = 'ゲームパッド接続中 · X / A / RB';
  }

  getHeldInput(): HeldInput { return { ...this.held }; }

  read(): Input {
    const input = { ...IDLE, ...this.direction, wings: this.held.wings, action: this.queued, actionHeld: this.held.action && this.actionAccepted };
    const result: Input = input;
    if (this.lanceQueued) result.lance = true;
    if (this.lanceReleased) result.lancePadReleased = true;
    if (this.lanceInterrupted) result.lancePadInterrupted = true;
    this.queued = false;
    this.lanceQueued = false;
    this.lanceReleased = false;
    this.lanceInterrupted = false;
    return result;
  }
}
