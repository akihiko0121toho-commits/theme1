import { FACTORY_LAYOUT as layout } from '../config/playtest.ts';
import type { Parameters } from '../config/parameters.ts';
import type { Point } from './attackGeometry.ts';
import type { Input, State } from './world.ts';

export type FactoryActivity = {
  railInside: boolean;
  rail: number;
  catapult: number;
  rings: number[];
};

export function createFactoryActivity(): FactoryActivity {
  return { railInside: false, rail: 0, catapult: 0, rings: layout.rings.map(() => 0) };
}

export function advanceFactory(activity: FactoryActivity, player: State, before: Point,
  wasGrounded: boolean, input: Input, dt: number, p: Parameters, canBoost: boolean) {
  activity.rail = Math.max(0, activity.rail - dt);
  activity.catapult = Math.max(0, activity.catapult - dt);

  const rail = layout.rail;
  const onRail = Math.abs(player.x - rail.x) <= rail.width / 2 && player.y <= rail.height;
  if (onRail && !activity.railInside && canBoost && player.stun === 0 && Math.abs(player.vx) > 1) {
    const horizontalLimit = Math.sqrt(Math.max(0, p.maxSpeed ** 2 - player.vy ** 2));
    const speed = Math.min(horizontalLimit, Math.max(Math.abs(player.vx), rail.speed));
    player.vx = Math.sign(player.vx) * speed;
    if (player.grounded && input.wings && player.vx * input.x > 0) player.landingMomentum = true;
    activity.rail = 0.55;
  }
  activity.railInside = onRail;

  const catapult = layout.catapult;
  if (wasGrounded && before.y <= p.bodyHeight / 2 + 0.05 &&
      Math.abs(before.x - catapult.x) <= catapult.width / 2 &&
      input.action && canBoost && !player.grounded && player.vy > 0 && player.stun === 0) {
    const verticalLimit = Math.sqrt(Math.max(0, p.maxSpeed ** 2 - player.vx ** 2));
    player.vy = Math.min(verticalLimit, Math.max(player.vy, catapult.launchSpeed));
    player.jumpHoldRemaining = 0;
    activity.catapult = 0.6;
  }

  layout.rings.forEach((ring, index) => {
    activity.rings[index] = Math.max(0, activity.rings[index] - dt);
    if (player.grounded || activity.rings[index] > 0) return;
    // 判定はXYのまま。左右どちらからでも中心線を開口内で横切れば点灯する。
    const crossed = (before.x < ring.x && player.x >= ring.x) || (before.x > ring.x && player.x <= ring.x);
    if (!crossed) return;
    const t = (ring.x - before.x) / (player.x - before.x);
    const y = before.y + (player.y - before.y) * t;
    if (Math.abs(y - ring.y) <= ring.radius - p.bodyHeight / 2) activity.rings[index] = 0.75;
  });
}
