import test from 'node:test';
import assert from 'node:assert/strict';
import { Battle, STEP } from '../src/games/number-defense/engine.ts';
import type { HealthSeed } from '../src/games/number-defense/health.ts';
import { LEVELS, type Level } from '../src/games/number-defense/levels.ts';
import {
  COLS,
  OPERATORS,
  ROWS,
  TOWERS,
  Health,
  inBounds,
  minimumLabel,
  numberParts,
  resolveTowers,
  type EnemyKind,
  type Operator,
  type Tower,
} from '../src/games/number-defense/rules.ts';

test('the six-tower example reproduces both snapshots and preserves the sign of the operator', () => {
  const layout: Tower[] = [
    { x: 4, y: 7, op: 'add', base: 1 },
    { x: 5, y: 7, op: 'add', base: 1 },
    { x: 6, y: 7, op: 'multiply', base: 2 },
    { x: 4, y: 8, op: 'subtract', base: 1 },
    { x: 5, y: 8, op: 'add', base: 3 },
    { x: 6, y: 8, op: 'divide', base: 2 },
  ];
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
  enemy.hit(towers[1]!.op, towers[1]!.operand);
  assert.deepEqual(enemy.parts(), ['5', '.85']);
  // Seven hits of -29/7 must leave exactly 1, which still survives.
  const boundary = new Health(30);
  for (let i = 0; i < 7; i++) boundary.hit(towers[1]!.op, towers[1]!.operand);
  assert.deepEqual(boundary.parts(), ['1', '']);
  assert.equal(boundary.defeated('normal'), false);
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

test('all four operators carry the full fractional source and target through successive hits', () => {
  const hp = new Health(13.75);
  hp.hit('add', -4.14);
  assert.deepEqual(hp.parts(), ['9', '.61']);
  hp.hit('multiply', 2.9);
  assert.deepEqual(hp.parts(), ['27', '.86']);
  hp.hit('divide', -2.9);
  assert.deepEqual(hp.parts(), ['−9', '.61']);
  hp.hit('subtract', -1.9);
  hp.hit('divide', -0.9);
  hp.hit('multiply', 0.99);
  assert.deepEqual(hp.parts(), ['8', '.48']);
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

test('every route stays within the 24 by 16 board and each test mission starts empty with 5000 funds', () => {
  assert.deepEqual([COLS, ROWS], [24, 16]);
  for (const level of LEVELS) {
    for (const path of level.paths) {
      assert.ok(path.every(inBounds));
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1]!,
          b = path[i]!;
        assert.equal(Math.abs(a.x - b.x) + Math.abs(a.y - b.y), 1);
      }
    }
    assert.deepEqual(level.towers, []);
    assert.equal(level.funds, 5000);
    assert.ok(
      level.waves.every((w) => w.groups.every((g) => level.paths[g.route])),
    );
  }
  assert.equal(LEVELS[2]!.paths.length, 2);
  assert.deepEqual(LEVELS[2]!.paths[0]!.at(-1), LEVELS[2]!.paths[1]!.at(-1));
});

test('building and selling recalculate from bases, conserve funds and respect all occupied cells', () => {
  const battle = new Battle(LEVELS[0]!);
  assert.ok(battle.place({ x: 5, y: 6 }, 'subtract'));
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

function shortLevel(
  towers: Tower[],
  hp: HealthSeed = 12,
  kind: EnemyKind = 'elite',
): Level {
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
        groups: [{ kind, count: 1, hp, route: 0 }],
        interval: 1,
        speed: 1,
      },
    ],
  };
}

test('all six towers fire exactly 30 simulation ticks apart while a target is in range', () => {
  assert.equal(30 * STEP, 1);
  for (const op of OPERATORS) {
    const level = shortLevel([{ x: 1, y: 1, op, base: TOWERS[op].base }], 128);
    level.waves[0]!.speed = 0.05;
    const battle = new Battle(level);
    battle.startWave();
    const shotTicks: number[] = [];
    for (let tick = 1; tick <= 120; tick++) {
      battle.tick();
      if (battle.effects.some((e) => e.type === 'shot' && e.age === 0))
        shotTicks.push(tick);
    }
    assert.deepEqual(shotTicks, [1, 31, 61, 91], op);
  }
});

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

test('combat keeps a repeating tower value exact through successive hits at the elite boundary', () => {
  const level = shortLevel(
    [
      { x: 1, y: 3, op: 'subtract', base: 5 },
      { x: 1, y: 4, op: 'divide', base: 3 },
    ],
    6,
  );
  // Only the subtraction tower can reach this stretch of the road.
  level.waves[0]!.speed = 0.05;
  const battle = new Battle(level);
  battle.startWave();
  for (let i = 0; i < 66; i++) battle.tick();
  assert.equal(battle.phase, 'running');
  assert.deepEqual(battle.enemies[0]!.label, ['1', '']); // 6 - 3 × (5/3)
  for (let i = 0; i < 30; i++) battle.tick();
  assert.equal(battle.phase, 'won');
});

test('shots use a circular four-cell radius and zero multipliers and divisors stay idle', () => {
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
    assert.equal(battle.effects.length, 1);
    assert.deepEqual(battle.enemies[0]!.label, [
      op === 'multiply' ? '−9' : '−16',
      '',
    ]);
    const zero = new Battle(shortLevel([{ x: 1, y: 1, op, base: 0 }]));
    zero.startWave();
    zero.tick();
    assert.equal(zero.effects.length, 0);
    assert.deepEqual(zero.enemies[0]!.label, ['12', '']);
  }
});

test('division and reciprocal multiplication include the exact square boundary for either sign', () => {
  for (const [op, base, minimum] of [
    ['divide', 100, 10000],
    ['divide', 5, 25],
    ['multiply', 0.2, 25],
    ['divide', 2.5, 6.25],
    ['multiply', 0.4, 6.25],
  ] as const) {
    for (const operand of [base, -base]) {
      for (const sign of [-1, 1]) {
        for (const offset of [-0.001, 0, 0.001]) {
          const hp = sign * (minimum + offset);
          const battle = new Battle(
            shortLevel([{ x: 1, y: 1, op, base: operand }], hp),
          );
          battle.startWave();
          battle.tick();
          assert.equal(
            battle.effects.some((e) => e.type === 'shot'),
            offset >= 0,
            `${hp} against ${op} ${operand}`,
          );
        }
      }
    }
  }
});

test('a ready tower skips the leading ineligible enemy and can fire as soon as a target qualifies', () => {
  const level = shortLevel([{ x: 1, y: 1, op: 'multiply', base: 0.2 }]);
  level.waves[0]!.groups = [
    { kind: 'normal', hp: 24.999, route: 0, count: 1 },
    { kind: 'elite', hp: -25, route: 0, count: 1 },
  ];
  level.waves[0]!.interval = STEP;
  const battle = new Battle(level);
  battle.startWave();
  battle.tick();
  assert.equal(battle.effects.length, 0);
  battle.tick();
  assert.deepEqual(
    battle.enemies.map((e) => e.label),
    [
      ['24', '.99'],
      ['−5', ''],
    ],
  );
  assert.equal(battle.effects.length, 1);
});

test('a negative multiplier or divisor converts a normal enemy on an eligible hit', () => {
  for (const [op, neighborValue] of [
    ['multiply', 2.5],
    ['divide', 4],
  ] as const) {
    // The out-of-range subtraction tower turns the base 2 into ×−0.5 or ÷−2.
    const level = shortLevel(
      [
        { x: 2, y: 3, op, base: 2 },
        { x: 2, y: 4, op: 'subtract', base: neighborValue },
      ],
      3.99,
      'normal',
    );
    level.lives = 5;
    const wave = level.waves[0]!;
    wave.interval = STEP;
    wave.groups.push({ kind: 'normal', hp: 4, count: 1, route: 0 });
    const battle = new Battle(level);
    battle.startWave();
    battle.tick();
    assert.equal(battle.effects.length, 0);
    battle.tick();
    assert.deepEqual(
      battle.enemies.map((enemy) => [enemy.kind, enemy.label.join('')]),
      [
        ['normal', '3.99'],
        ['elite', '−2'],
      ],
    );
    for (let t = 0; t < 60 && battle.phase === 'running'; t++) battle.tick();
    assert.equal(battle.phase, 'won');
    assert.equal(battle.kills, 0);
    assert.equal(battle.lives, 2); // The normal costs one life and the converted elite costs two.
  }
});

test('an enemy converted at −1 retains its elite bounty after a second sign change', () => {
  const level = shortLevel(
    [
      { x: 3, y: 0, op: 'divide', base: -1 },
      { x: 0, y: 3, op: 'multiply', base: -1 },
      { x: 2, y: 2, op: 'subtract', base: 1 },
    ],
    1,
    'normal',
  );
  const battle = new Battle(level);
  battle.startWave();
  battle.tick(); // 1 → −1 (elite) → 1 (elite) → 0
  assert.equal(battle.phase, 'won');
  assert.equal(battle.kills, 1);
  assert.equal(battle.funds, level.funds + 5);
});

test('crossing zero with addition or subtraction still defeats a normal enemy as a normal', () => {
  for (const [op, base] of [
    ['add', -3],
    ['subtract', 3],
  ] as const) {
    const level = shortLevel([{ x: 1, y: 1, op, base }], 2, 'normal');
    const battle = new Battle(level);
    battle.startWave();
    battle.tick();
    assert.equal(battle.kills, 1);
    assert.equal(battle.funds, level.funds + 3);
  }
});

test('each shot checks current HP against the exact square of the resolved operand', () => {
  const layout: Tower[] = [
    { x: 3, y: 0, op: 'divide', base: 9 },
    { x: 1, y: 3, op: 'divide', base: 10 },
    { x: 1, y: 4, op: 'divide', base: 3 },
  ];
  // The first shot brings both enemies to a displayed 11.11. Only 100/9
  // reaches the second tower's threshold of (10/3)², exactly.
  for (const [hp, shots, label] of [
    [100, 2, ['3', '.33']],
    [99.999, 1, ['11', '.11']],
  ] as const) {
    const battle = new Battle(shortLevel(layout, hp));
    const minimum = battle.towerAt({ x: 1, y: 3 })!.targetMinimum!;
    assert.equal(minimumLabel(minimum), '100/9');
    battle.startWave();
    battle.tick();
    assert.equal(battle.effects.length, shots);
    assert.deepEqual(battle.enemies[0]!.label, label);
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

test('tower snapshots apply modulus, real roots, scaling and addition in that order', () => {
  const layout: Tower[] = [
    { x: 3, y: 3, op: 'add', base: -16 },
    { x: 3, y: 2, op: 'subtract', base: 1 },
    { x: 2, y: 3, op: 'multiply', base: 2 },
    { x: 4, y: 3, op: 'root', base: 2 },
    { x: 3, y: 4, op: 'modulus', base: null },
  ];
  const resolved = resolveTowers(layout);
  assert.equal(resolved[0]!.side, 7); // sqrt(|-16|) × 2 - 1
  const modulus = resolved[4]!;
  assert.deepEqual(
    [modulus.base, modulus.side, modulus.value, modulus.operand],
    [null, null, null, null],
  );
  assert.deepEqual(resolveTowers([...layout].reverse()).reverse(), resolved);
  for (const [base, degree, expected] of [
    [-9, 2, -9],
    [-8, 3, -2],
    [32, 2.5, 4],
    [4, 0.5, 16],
    [4, 0, 4],
  ] as const) {
    const [target] = resolveTowers([
      { x: 1, y: 1, op: 'add', base },
      { x: 2, y: 1, op: 'root', base: degree },
    ]);
    assert.equal(target!.side, expected);
  }
});

test('integer attack degrees retain every real and complex branch, fractional values and repeated zero roots', () => {
  for (const [hp, degree, expected] of [
    [16, 4.9, ['2', '2i', '−2', '−2i']],
    [-9, 2, ['3i', '−3i']],
    [2, 2, ['1.41', '−1.41']],
    [0, 3, ['0', '0', '0']],
    [{ real: 3, imaginary: 4 }, 2, ['2+i', '−2−i']],
  ] as const) {
    const roots = new Health(hp).hit('root', degree)!;
    assert.equal(roots.degree, BigInt(expected.length));
    assert.deepEqual(
      expected.map((_, i) => roots.at(BigInt(i)).parts().join('')),
      expected,
    );
  }
  const roots = new Health(2).roots(2n);
  assert.equal(
    roots.at(0n).meetsMinimum({ numerator: 14142n, denominator: 10000n }),
    true,
  );
  assert.equal(
    roots.at(0n).meetsMinimum({ numerator: 14143n, denominator: 10000n }),
    false,
  );
});

test('complex HP scales both components and doubles travel speed until taking its modulus', () => {
  const hp = new Health({ real: 3, imaginary: 4 });
  assert.equal(hp.meetsMinimum({ numerator: 5n, denominator: 1n }), true);
  assert.equal(
    hp.meetsMinimum({ numerator: 5001n, denominator: 1000n }),
    false,
  );
  hp.hit('add', -3);
  hp.hit('multiply', 0.5);
  assert.equal(hp.parts().join(''), '2i');
  hp.hit('divide', -2);
  hp.hit('subtract', 2);
  assert.equal(hp.parts().join(''), '−2−i');
  assert.equal(hp.defeated('normal'), false);
  assert.equal(
    new Health({ real: 3, imaginary: -1e-6 }).parts().join(''),
    '3−1e-6i',
  );
  const level = shortLevel([], { real: 3, imaginary: 4 }, 'normal');
  const battle = new Battle(level);
  battle.startWave();
  battle.tick();
  assert.equal(battle.enemies[0]!.distance, 2 * STEP);
  assert.ok(battle.place({ x: 1, y: 1 }, 'modulus'));
  battle.tick();
  assert.equal(battle.enemies[0]!.health.complex, false);
  assert.deepEqual(battle.enemies[0]!.label, ['5', '']);
  assert.equal(battle.enemies[0]!.distance, 3 * STEP);
});

test('modulus hits before roots, negative real branches survive, and sub-unit root towers stay idle', () => {
  const level = shortLevel(
    [
      { x: 3, y: 0, op: 'root', base: 2.9 },
      { x: 0, y: 3, op: 'modulus', base: null },
    ],
    { real: 3, imaginary: 4 },
    'normal',
  );
  const battle = new Battle(level);
  battle.startWave();
  battle.tick();
  assert.deepEqual(
    battle.enemies.map((e) => [e.kind, e.label.join(''), e.distance]),
    [
      ['normal', '2.23', STEP],
      ['elite', '−2.23', STEP],
    ],
  );
  for (const base of [-2, 0, 0.99, 1]) {
    const b = new Battle(
      shortLevel([{ x: 1, y: 1, op: 'root', base }], 9, 'normal'),
    );
    b.startWave();
    b.tick();
    assert.equal(b.towers[0]!.targetMinimum === null, base < 1);
    assert.equal(
      b.effects.filter((e) => e.type === 'shot').length,
      base === 1 ? 1 : 0,
    );
    assert.deepEqual(b.enemies[0]!.label, ['9', '']);
  }
});

test('large root families keep every branch and detach only the enemy that was hit', () => {
  const b = new Battle(
    shortLevel([{ x: 1, y: 1, op: 'root', base: 1000000 }], 16, 'normal'),
  );
  const count = (complexOnly = false) =>
    b.enemies
      .filter((e) => !complexOnly || e.health.complex)
      .reduce(
        (sum, e) => sum + (e.roots ? e.roots.end - e.roots.start : 1n),
        0n,
      );
  b.startWave();
  b.tick();
  assert.equal(count(), 1000000n);
  assert.equal(count(true), 999998n);
  assert.ok(b.enemies.length <= 5);
  assert.ok(b.sell({ x: 1, y: 1 }));
  assert.ok(b.place({ x: 1, y: 1 }, 'modulus'));
  b.tick();
  assert.equal(count(), 1000000n);
  assert.equal(count(true), 999997n);
  for (let t = 0; t < 40; t++) b.tick();
  assert.equal(b.phase, 'lost');
});

test('all three missions can be cleared through their regular building and wave controls', () => {
  type Build = [Operator, number, number];
  const plans: Build[][] = [
    [
      ['divide', 11, 8],
      ['divide', 8, 8],
      ['divide', 9, 5],
      ['subtract', 20, 4],
      ['subtract', 13, 6],
    ],
    [
      ['modulus', 7, 7],
      ['divide', 6, 13],
      ['divide', 7, 9],
      ['divide', 4, 4],
      ['subtract', 13, 12],
      ['subtract', 21, 14],
    ],
    [
      ['modulus', 4, 10],
      ['modulus', 14, 7],
      ['divide', 1, 3],
      ['divide', 5, 4],
      ['divide', 12, 5],
      ['divide', 4, 15],
      ['divide', 8, 9],
      ['divide', 7, 3],
      ['subtract', 21, 10],
      ['subtract', 11, 10],
      ['subtract', 14, 6],
    ],
  ];
  for (const [index, level] of LEVELS.entries()) {
    const battle = new Battle(level);
    for (const [op, x, y] of plans[index]!)
      assert.ok(battle.place({ x, y }, op));
    for (let i = 0; i < level.waves.length; i++) {
      assert.ok(battle.startWave());
      for (let t = 0; t < 5000 && battle.phase === 'running'; t++)
        battle.tick();
      assert.equal(
        battle.phase,
        i === level.waves.length - 1 ? 'won' : 'build',
      );
    }
    assert.equal(battle.lives, level.lives);
    assert.equal(battle.wave, level.waves.length);
  }
});
