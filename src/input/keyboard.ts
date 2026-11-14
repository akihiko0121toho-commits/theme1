import { KEYS } from '../config/keys.ts';
import { normalize } from '../simulation/math.ts';
import type { Input } from '../simulation/world.ts';

export type HeldInput = Record<keyof typeof KEYS, boolean>;

export class Keyboard {
  private held = new Set<string>();
  private actionHeldCodes = new Set<string>();
  private queued = false;
  private lanceQueued = false;
  private lanceHeldCodes = new Set<string>();
  private lanceReleased = false;
  private codes = new Set<string>(Object.values(KEYS).flat());
  constructor() {
    window.addEventListener('keydown', event => {
      if (!this.codes.has(event.code)) return;
      event.preventDefault();
      // OS のキーリピートと、同じキーの二重 keydown の両方を抑制。
      if (!event.repeat && !this.held.has(event.code) && KEYS.action.some(k => k === event.code)) {
        this.queued = true;
        this.actionHeldCodes.add(event.code);
      }
      if (!event.repeat && !this.held.has(event.code) && KEYS.lance.some(k => k === event.code)) {
        if (this.lanceHeldCodes.size === 0) this.lanceQueued = true;
        this.lanceHeldCodes.add(event.code);
      }
      this.held.add(event.code);
    });
    window.addEventListener('keyup', event => {
      if (this.codes.has(event.code)) event.preventDefault();
      this.held.delete(event.code);
      this.actionHeldCodes.delete(event.code);
      if (this.lanceHeldCodes.delete(event.code) && this.lanceHeldCodes.size === 0) this.lanceReleased = true;
    });
    window.addEventListener('blur', () => this.clear());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.clear(); });
  }
  clear() {
    this.held.clear();
    this.actionHeldCodes.clear();
    this.lanceHeldCodes.clear();
    this.queued = false;
    this.lanceQueued = false;
    this.lanceReleased = false;
  }
  // 表示専用のスナップショット。逆方向の同時押しも個別に返し、単発入力を消費しない。
  getHeldInput(): HeldInput {
    const down = (keys: readonly string[]) => keys.some(key => this.held.has(key));
    return {
      left: down(KEYS.left), right: down(KEYS.right),
      up: down(KEYS.up), down: down(KEYS.down),
      wings: down(KEYS.wings), action: down(KEYS.action),
      lance: down(KEYS.lance),
    };
  }
  // 押下イベントは次の物理 tick で一度だけ消費。描画フレームでは消費しない。
  read(): Input {
    const down = (keys: readonly string[]) => keys.some(k => this.held.has(k));
    const direction = normalize(Number(down(KEYS.right)) - Number(down(KEYS.left)), Number(down(KEYS.up)) - Number(down(KEYS.down)));
    // blur後のキーリピートだけでは、長押し効果を再開させない。
    const input = { ...direction, wings: down(KEYS.wings), action: this.queued, actionHeld: this.actionHeldCodes.size > 0 };
    const result: Input = input;
    if (this.lanceQueued) result.lance = true;
    if (this.lanceReleased) result.lanceKeyReleased = true;
    this.queued = false;
    this.lanceQueued = false;
    this.lanceReleased = false;
    return result;
  }
}
