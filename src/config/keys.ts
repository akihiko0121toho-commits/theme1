// KeyboardEvent.code を指定します。例：KeyM → KeyX で翼操作を X に変更。
// 各配列は同じ操作の別キー。変更後は保存すると Vite が再読み込みします。
// キー割り当ては今回の指定に基づく値。物理設定とは独立しています。
export const KEYS = {
  left: ['KeyA'], right: ['KeyD'],
  up: ['KeyW'], down: ['KeyS'],
  wings: ['KeyM'], action: ['Space'],
  // ランスの単発入力。別キーのcodeへ変更可能。
  lance: ['KeyN'],
} as const;
