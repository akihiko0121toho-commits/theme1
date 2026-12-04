import test from 'node:test';
import assert from 'node:assert/strict';
import { COMBAT } from '../src/config/combat.ts';
import { PARAMETERS } from '../src/config/parameters.ts';
import { FACTORY_LAYOUT as layout, PLAYTEST_COMBAT, PLAYTEST_PARAMETERS as p } from '../src/config/playtest.ts';
import { createGate } from '../src/simulation/combat.ts';
import { advanceFactory, createFactoryActivity } from '../src/simulation/factory.ts';
import { nextLesson, TUTORIAL_LESSONS } from '../src/simulation/tutorial.ts';
import { createState, IDLE, step } from '../src/simulation/world.ts';

test('門は試遊版でのみ左側に移動し、耐久とランスの条件は共用する', () => {
  assert.ok(createGate(p, PLAYTEST_COMBAT).x < layout.spawnX);
  assert.equal(createGate(PARAMETERS, COMBAT).x, 212);
  assert.equal(createGate(p, PLAYTEST_COMBAT).maxHp, COMBAT.gate.maxHp);
  assert.equal(PLAYTEST_COMBAT.lance, COMBAT.lance);
});

test('レールは進行方向に一度だけ加速し、部屋上部を横切るだけでは作動しない', () => {
  const player = createState(p);
  const activity = createFactoryActivity();
  player.x = layout.rail.x;
  player.y = layout.rail.height + 1;
  player.vx = -10;
  const input = { ...IDLE, x: -1, wings: true };
  const tick = () => advanceFactory(activity, player, player, player.grounded, input, p.fixedStep, p, true);
  tick();
  assert.equal(player.vx, -10);
  player.y = p.bodyHeight / 2;
  tick();
  assert.equal(player.vx, -layout.rail.speed);
  assert.ok(activity.rail > 0);
  player.vx = -15;
  tick();
  assert.equal(player.vx, -15);
});

test('発射台は接地からのジャンプで打ち上げ、単なる通過では発動しない', () => {
  const player = createState(p);
  const activity = createFactoryActivity();
  player.x = layout.catapult.x;
  const before = { x: player.x, y: player.y };
  advanceFactory(activity, player, before, true, IDLE, p.fixedStep, p, true);
  assert.equal(activity.catapult, 0);
  const jump = { ...IDLE, action: true, actionHeld: true };
  step(player, jump, p.fixedStep, p);
  advanceFactory(activity, player, before, true, jump, p.fixedStep, p, true);
  assert.equal(player.vy, layout.catapult.launchSpeed);
  assert.ok(activity.catapult > 0);
});

test('3基のリングは異なる高さと径があり、開口内で中心線を横切れば往復で作動する', () => {
  assert.equal(new Set(layout.rings.map(ring => ring.y)).size, 3);
  assert.equal(new Set(layout.rings.map(ring => ring.radius)).size, 3);
  for (const [index, ring] of layout.rings.entries()) {
    for (const direction of [-1, 1]) {
      const player = createState(p);
      const activity = createFactoryActivity();
      Object.assign(player, { x: ring.x + direction, y: ring.y, grounded: false });
      advanceFactory(activity, player, { x: ring.x - direction, y: ring.y }, false, IDLE, p.fixedStep, p, true);
      assert.ok(activity.rings[index] > 0);
      player.y += ring.radius + 1;
      const missed = createFactoryActivity();
      advanceFactory(missed, player, { x: ring.x - direction, y: player.y }, false, IDLE, p.fixedStep, p, true);
      assert.equal(missed.rings[index], 0);
    }
  }
});

test('チュートリアルはジャンプだけで飛行を完了せず、方向付きの羽ばたきで終了する', () => {
  const player = createState(p);
  const walk = { ...IDLE, x: 1 };
  const wings = { ...IDLE, wings: true };
  const run = { ...walk, ...wings, x: 1 };
  const flap = { ...wings, action: true };
  const advance = (lesson, input, serial = player.flapSerial) => nextLesson(lesson, input, player, serial, false, p);
  assert.equal(advance(0, walk), 1);
  assert.equal(advance(1, wings), 2);
  player.vx = p.walkSpeed + 1;
  assert.equal(advance(2, run), 3);
  assert.equal(advance(3, flap), 3);
  player.flapSerial++;
  assert.equal(advance(3, flap, 0), 4);
  player.flapSerial++;
  assert.equal(advance(4, flap, 1), 5);
  assert.equal(advance(5, flap, 1), 5);
  assert.equal(advance(5, { ...flap, y: 1 }, 1), TUTORIAL_LESSONS.length);
});
