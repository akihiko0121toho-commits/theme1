import { GamepadInput } from './gamepad.ts';
import { Keyboard, type HeldInput } from './keyboard.ts';
import { IDLE, type Input } from '../simulation/world.ts';

export class Controls {
  private keyboard: Keyboard;
  private gamepad: GamepadInput;
  private focused: boolean;

  constructor(keyboard = new Keyboard(), gamepad = new GamepadInput()) {
    this.keyboard = keyboard;
    this.gamepad = gamepad;
    this.focused = document.hasFocus();
    window.addEventListener('blur', () => {
      this.focused = false;
      this.clear();
    });
    window.addEventListener('focus', () => { this.focused = true; });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.clear();
    });
  }

  clear() {
    this.keyboard.clear();
    this.gamepad.clear();
  }

  poll() {
    if (this.focused && !document.hidden) this.gamepad.poll();
  }

  getGamepadStatus() {
    return { text: this.gamepad.status, deviceName: this.gamepad.deviceName };
  }

  getHeldInput(): HeldInput {
    const keyboard = this.keyboard.getHeldInput();
    const gamepad = this.gamepad.getHeldInput();
    return {
      left: keyboard.left || gamepad.left, right: keyboard.right || gamepad.right,
      up: keyboard.up || gamepad.up, down: keyboard.down || gamepad.down,
      wings: keyboard.wings || gamepad.wings, action: keyboard.action || gamepad.action,
      lance: keyboard.lance || gamepad.lance,
    };
  }

  read(): Input {
    if (!this.focused || document.hidden) return { ...IDLE };
    const keyboard = this.keyboard.read();
    const gamepad = this.gamepad.read();
    // 同時操作の方向はキーボードを優先。X・A相当の操作は両方の入力を受け付ける。
    const direction = keyboard.x !== 0 || keyboard.y !== 0 ? keyboard : gamepad;
    return {
      x: direction.x, y: direction.y,
      wings: keyboard.wings || gamepad.wings,
      action: keyboard.action || gamepad.action,
      actionHeld: keyboard.actionHeld || gamepad.actionHeld,
      ...((keyboard.lance || gamepad.lance) ? { lance: true } : {}),
    };
  }
}
