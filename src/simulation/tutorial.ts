import type { Input, State } from './world.ts';
import type { Parameters } from '../config/parameters.ts';

export const TUTORIAL_LESSONS = [
  ['左右に歩く', 'A / D', '十字キー ← / → または左スティック'],
  ['翼を広げる', 'M を長押し', 'X を長押し'],
  ['翼を広げたまま走る', 'M ＋ A / D', 'X ＋ 左右方向'],
  ['跳んでから、空中でもう一度押して羽ばたく', 'M を押しながら Space → Space', 'X を押しながら A → A'],
  ['空中で羽ばたいて加速する', 'M ＋ Space 長押し', 'X ＋ A 長押し'],
  ['方向を入れながら羽ばたいて進路を変える', 'M ＋ WASD ＋ Space', 'X ＋ 方向入力 ＋ A'],
] as const;

export function nextLesson(lesson: number, input: Input, state: State, flapSerial: number, reversed: boolean, p: Parameters) {
  const flapped = state.flapSerial !== flapSerial;
  const complete = [
    input.x !== 0,
    input.wings,
    input.wings && input.x !== 0 && state.grounded && Math.abs(state.vx) > p.walkSpeed,
    flapped,
    flapped,
    input.wings && input.action && (input.x !== 0 || input.y !== 0) &&
      (flapped || reversed),
  ];
  return complete[lesson] ? lesson + 1 : lesson;
}
