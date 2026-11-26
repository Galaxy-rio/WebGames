import test from 'node:test';
import assert from 'node:assert/strict';
import { Battle } from '../src/games/number-defense/engine.ts';
import { LEVELS, type Level } from '../src/games/number-defense/levels.ts';
import {
  COLS,
  ROWS,
  Health,
  cellKey,
  inBounds,
  numberParts,
  resolveTowers,
  type Operator,
  type Tower,
} from '../src/games/number-defense/rules.ts';

test('the six-tower encounter reproduces both snapshots and preserves the sign of the operator', () => {
  const layout = LEVELS[1]!.towers;
  const towers = resolveTowers(layout);
  assert.deepEqual(
    towers.map((t) => t.side),
    [1, 6, 2, 5, 1.5, 7],
  );
  assert.deepEqual(
    towers.map((t) => t.value),
    [2.5, -29 / 7, 3.5, 11, 4, 13],
  );
  assert.equal(towers[1]!.op, 'add');
  assert.deepEqual(numberParts(towers[1]!.value), ['−4', '.14']);
  const enemy = new Health(10);
  enemy.hit(towers[1]!.op, towers[1]!.value);
  assert.deepEqual(enemy.parts(), ['6', '']);
  assert.deepEqual(resolveTowers([...layout].reverse()).reverse(), towers);
});

test('division within a snapshot preserves an exact integer at the attack boundary', () => {
  const [center] = resolveTowers([
    { x: 1, y: 1, op: 'subtract', base: 3 },
    { x: 2, y: 0, op: 'divide', base: 5 },
    { x: 2, y: 2, op: 'divide', base: 3 },
    { x: 0, y: 2, op: 'multiply', base: 5 },
  ]);
  assert.equal(center!.value, 1);
});

test('adjacent sources never amplify each other recursively or wrap across map edges', () => {
  const add = (x: number, y: number): Tower => ({ op: 'add', base: 1, x, y });
  const pair = resolveTowers([add(3, 4), add(4, 4)]);
  assert.deepEqual(
    pair.map((t) => t.value),
    [2, 2],
  );
  assert.deepEqual(resolveTowers(pair), pair);
  assert.deepEqual(
    resolveTowers([add(0, 2), add(23, 1)]).map((t) => t.value),
    [1, 1],
  );
  for (const op of ['multiply', 'divide'] as const) {
    const pairWithZero = resolveTowers([
      add(3, 4),
      { x: 4, y: 4, op, base: 0 },
    ]);
    assert.equal(pairWithZero[0]!.side, 1);
  }
});

test('each hit truncates the source toward zero and retains the fractional target', () => {
  const hp = new Health(13.75);
  hp.hit('add', -4.14);
  assert.deepEqual(hp.parts(), ['9', '.75']);
  hp.hit('multiply', 2.9);
  assert.deepEqual(hp.parts(), ['19', '.5']);
  hp.hit('divide', -2.9);
  assert.deepEqual(hp.parts(), ['−9', '.75']);
  hp.hit('subtract', -1.9);
  hp.hit('divide', -0.9);
  hp.hit('multiply', 0.99);
  assert.deepEqual(hp.parts(), ['−8', '.75']);
  assert.deepEqual(numberParts(-0.5), ['−0', '.5']);
  assert.equal(new Health(1e-7).defeated('normal'), true);
});

test('normal and elite enemies use different open defeat boundaries', () => {
  for (const n of [0, 0.56, -0.56, 0.999999, -0.999999]) {
    assert.ok(new Health(n).defeated('elite'));
    assert.ok(new Health(n).defeated('normal'));
  }
  assert.equal(new Health(1).defeated('normal'), false);
  assert.equal(new Health(1).defeated('elite'), false);
  const elite = new Health(2);
  elite.hit('subtract', 3);
  assert.equal(elite.negative, true);
  assert.equal(elite.defeated('normal'), true);
  assert.equal(elite.defeated('elite'), false);
  elite.hit('divide', 2);
  assert.equal(elite.defeated('elite'), true);
});

test('large real values can still converge after a long chain of multiplications', () => {
  const hp = new Health(1);
  for (let i = 0; i < 330; i++) hp.hit('multiply', 10);
  assert.deepEqual(hp.parts(), ['1', '.00e330']);
  for (let i = 0; i < 330; i++) hp.hit('divide', 10);
  assert.deepEqual(hp.parts(), ['1', '']);
  assert.equal(hp.defeated('elite'), false);
  hp.hit('divide', 3);
  assert.equal(hp.defeated('elite'), true);
});

test('every route stays within the 24 by 16 board and every starter tower is buildable', () => {
  assert.deepEqual([COLS, ROWS], [24, 16]);
  for (const level of LEVELS) {
    const road = new Set(level.paths.flat().map(cellKey));
    for (const path of level.paths) {
      assert.ok(path.every(inBounds));
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1]!,
          b = path[i]!;
        assert.equal(Math.abs(a.x - b.x) + Math.abs(a.y - b.y), 1);
      }
    }
    assert.ok(level.towers.every((t) => inBounds(t) && !road.has(cellKey(t))));
    assert.equal(new Set(level.towers.map(cellKey)).size, level.towers.length);
    assert.ok(
      level.waves.every((w) => w.groups.every((g) => level.paths[g.route])),
    );
  }
  assert.equal(LEVELS[2]!.paths.length, 2);
  assert.deepEqual(LEVELS[2]!.paths[0]!.at(-1), LEVELS[2]!.paths[1]!.at(-1));
});

test('building and selling recalculate from bases, conserve funds and respect all occupied cells', () => {
  const battle = new Battle(LEVELS[0]!);
  const before = battle.towers,
    funds = battle.funds;
  for (const cell of [
    battle.level.paths[0]![0]!,
    before[0]!,
    { x: -1, y: 0 },
    { x: 0.5, y: 2 },
  ])
    assert.equal(battle.place(cell, 'add'), false);
  assert.equal(battle.funds, funds);
  const slot = { x: 4, y: 6 };
  assert.ok(battle.place(slot, 'add'));
  assert.equal(battle.funds, funds - 14);
  assert.equal(battle.towerAt({ x: 5, y: 6 })!.value, 2);
  assert.equal(battle.place(slot, 'divide'), false);
  assert.ok(battle.sell(slot));
  assert.equal(battle.sell(slot), false);
  assert.deepEqual(battle.towers, before);
  assert.equal(battle.funds, funds);
  battle.funds = 11;
  assert.equal(battle.place(slot, 'subtract'), false);
  assert.equal(battle.funds, 11);
});

function shortLevel(towers: Tower[], hp = 12): Level {
  return {
    ...LEVELS[0]!,
    lives: 1,
    paths: [
      [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
      ],
    ],
    towers,
    waves: [
      {
        groups: [{ kind: 'elite', count: 1, hp, route: 0 }],
        interval: 1,
        speed: 1,
      },
    ],
  };
}

test('simultaneous attacks obey operator precedence regardless of construction order', () => {
  const towers: Tower[] = [
    { x: 0, y: 3, op: 'add', base: 4 },
    { x: 3, y: 0, op: 'divide', base: 2 },
  ];
  for (const layout of [towers, [...towers].reverse()]) {
    const battle = new Battle(shortLevel(layout));
    battle.startWave();
    battle.tick();
    assert.deepEqual(battle.enemies[0]!.label, ['10', '']);
  }
});

test('shots use a circular four-cell radius and zero integer multipliers and divisors do not fire', () => {
  for (const [x, y, expected] of [
    [0, 4, 11],
    [3, 3, 12],
  ]) {
    const battle = new Battle(
      shortLevel([{ x: x!, y: y!, op: 'subtract', base: 1 }]),
    );
    battle.startWave();
    battle.tick();
    assert.deepEqual(battle.enemies[0]!.label, [String(expected), '']);
  }
  for (const op of ['multiply', 'divide'] as const) {
    const battle = new Battle(shortLevel([{ x: 1, y: 1, op, base: -0.75 }]));
    battle.startWave();
    battle.tick();
    assert.equal(battle.effects.length, 0);
    assert.deepEqual(battle.enemies[0]!.label, ['12', '']);
  }
});

test('an elite can cross zero during combat, remain frozen on pause, then reach the core', () => {
  const battle = new Battle(
    shortLevel([{ x: 0, y: 1, op: 'subtract', base: 3 }], 2),
  );
  assert.ok(battle.startWave());
  assert.equal(battle.startWave(), false);
  battle.tick();
  assert.deepEqual(battle.enemies[0]!.label, ['−1', '']);
  battle.pause();
  const distance = battle.enemies[0]!.distance;
  for (let i = 0; i < 60; i++) battle.tick();
  assert.equal(battle.enemies[0]!.distance, distance);
  battle.resume();
  for (let i = 0; i < 60; i++) battle.tick();
  assert.equal(battle.phase, 'lost');
  assert.equal(battle.lives, 0);
  assert.equal(battle.place({ x: 2, y: 2 }, 'add'), false);
  assert.equal(battle.startWave(), false);
});

test('all three missions can be cleared through their regular building and wave controls', () => {
  type Build = [Operator, number, number];
  const plans: Build[][][] = [
    [
      [
        ['divide', 7, 6],
        ['subtract', 17, 8],
        ['multiply', 16, 8],
      ],
      [['divide', 19, 11]],
    ],
    [
      [
        ['divide', 3, 3],
        ['divide', 10, 7],
        ['divide', 18, 11],
      ],
      [['divide', 14, 5]],
    ],
    [
      [
        ['divide', 7, 5],
        ['divide', 10, 8],
        ['divide', 17, 10],
        ['divide', 20, 8],
      ],
      [
        ['add', 18, 10],
        ['divide', 12, 9],
      ],
      [
        ['divide', 7, 9],
        ['subtract', 18, 5],
      ],
    ],
  ];
  for (const [index, level] of LEVELS.entries()) {
    const battle = new Battle(level);
    for (let i = 0; i < level.waves.length; i++) {
      for (const [op, x, y] of plans[index]![i] ?? [])
        assert.ok(battle.place({ x, y }, op));
      assert.ok(battle.startWave());
      for (let t = 0; t < 5000 && battle.phase === 'running'; t++)
        battle.tick();
      assert.equal(
        battle.phase,
        i === level.waves.length - 1 ? 'won' : 'build',
      );
    }
    assert.ok(battle.lives > 0);
    assert.equal(battle.wave, level.waves.length);
  }
});
