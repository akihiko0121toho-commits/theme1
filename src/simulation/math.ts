export const clamp = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
export const approach = (v: number, target: number, step: number) =>
  v < target ? Math.min(v + step, target) : Math.max(v - step, target);
export const wrapAngle = (v: number) => Math.atan2(Math.sin(v), Math.cos(v));
export const turnToward = (angle: number, target: number, maxStep: number) =>
  angle + clamp(wrapAngle(target - angle), -maxStep, maxStep);
export const magnitude = (x: number, y: number) => Math.hypot(x, y);
export function normalize(x: number, y: number) {
  const length = magnitude(x, y);
  return length > 0 ? { x: x / length, y: y / length } : { x: 0, y: 0 };
}
// 機首の真後ろを中心とする領域。速度方向は参照しない。
export function isRearInput(heading: number, x: number, y: number, totalDegrees: number) {
  if (x === 0 && y === 0) return false;
  return Math.abs(wrapAngle(Math.atan2(y, x) - heading)) >= Math.PI - totalDegrees * Math.PI / 360;
}
export const impactAngle = (normalSpeed: number, totalSpeed: number) =>
  Math.asin(clamp(normalSpeed / Math.max(totalSpeed, 1e-9), 0, 1)) * 180 / Math.PI;
