import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { Battle, STEP } from '../src/games/number-defense/engine.ts';
import {
  enemyPieces,
  FIELD_WIDTH,
  FIELD_HEIGHT,
  fieldArtwork,
  mapPreview,
  TILE,
} from '../src/games/number-defense/art.ts';
import {
  insideContours,
  routePoint,
  terrainContours,
} from '../src/games/number-defense/terrain.ts';
import { LEVELS, type Level } from '../src/games/number-defense/levels.ts';
import {
  COLS,
  OPERATORS,
  ROWS,
  TOWERS,
  Health,
  cellKey,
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
    resolveTowers([add(0, 2), add(COLS - 1, 1)]).map((t) => t.value),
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

test('20 by 12 missions share route geometry with the preview, bridges and tunnels', () => {
  assert.deepEqual([COLS, ROWS], [20, 12]);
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
    const battle = new Battle(level);
    assert.equal(level.terrain.length, ROWS);
    const crossingNames = new Set<string>();
    let blocked = 0;
    for (const [y, row] of level.terrain.entries()) {
      assert.equal(row.length, COLS);
      assert.match(row, /^[.,t~hH]+$/);
      for (const [x, token] of [...row].entries()) {
        const cell = { x, y },
          onRoad = battle.road.has(cellKey(cell));
        if (token === '.' || token === ',') {
          if (!onRoad) assert.equal(battle.buildIssue(cell, 'add'), '');
          continue;
        }
        if (token === 't') assert.ok(!onRoad);
        const expected =
          token === '~'
            ? onRoad
              ? '桥面'
              : '河流'
            : token === 't'
              ? '树木'
              : onRoad
                ? '隧道'
                : '山地';
        assert.equal(battle.terrainAt(cell), expected);
        if (onRoad) crossingNames.add(expected);
        assert.equal(battle.place(cell, 'add'), false);
        blocked++;
      }
    }
    assert.deepEqual(crossingNames, new Set(['桥面', '隧道']));
    assert.equal(blocked, battle.obstacles.size);
    const { trees, contours, passages } = battle.landscape;
    assert.ok(
      trees.length > 0 &&
        contours.high.length &&
        contours.low.length &&
        contours.meadow.length,
    );
    const occupied = new Set([...battle.road, ...battle.obstacles.keys()]);
    assert.ok(COLS * ROWS - occupied.size >= COLS * ROWS * 0.6);
    assert.deepEqual(
      new Set(passages.flat().map((p) => p.kind)),
      new Set(['bridge', 'tunnel']),
    );
    const art = fieldArtwork(level);
    const routes = [
      ...mapPreview(level).matchAll(/<path data-route="\d+" d="[^"]+"\/>/g),
    ];
    assert.equal(routes.length, level.paths.length);
    for (const [shared] of routes) assert.ok(art.includes(shared));
    for (const name of ['bridge', 'tunnel'])
      assert.ok(art.includes('data-crossing="' + name + '"'));
    assert.match(art, /data-shadow="peak"/);
    assert.match(art, /data-shadow="bank"/);
    assert.equal(
      (art.match(/data-terrain="tree"/g) ?? []).length,
      trees.length,
    );
    assert.ok(
      level.waves.some((w) => w.groups.some((g) => g.shield !== undefined)),
    );
    assert.ok(
      level.waves.every((w) =>
        w.groups.every((g) => level.paths[g.route] && Number.isFinite(g.hp)),
      ),
    );
  }
  assert.equal(LEVELS[2]!.paths.length, 2);
  assert.deepEqual(LEVELS[2]!.paths[0]!.at(-1), LEVELS[2]!.paths[1]!.at(-1));
});

// Render the actual board layers in distinct flat inks so these assertions see
// seams and occlusion, including a shadow accidentally painted over the deck.
const mapInks = {
  road: 0xffffff,
  'road-verge': 0xffaa00,
  rail: 0x00ffff,
  'tunnel-mouth': 0xff00ff,
  'bridge-shadow': 0xff0000,
};
async function boardPixels(level: Level) {
  const art = fieldArtwork(level).replace(
    /var\(--([\w-]+)\)/g,
    (_, name: string) => {
      if (name === 'peak-opacity') return '1';
      const ink = mapInks[name as keyof typeof mapInks] ?? 0;
      return '#' + ink.toString(16).padStart(6, '0');
    },
  );
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${FIELD_WIDTH}" height="${FIELD_HEIGHT}">${art}</svg>`;
  const pixels = await sharp(Buffer.from(svg)).removeAlpha().raw().toBuffer();
  return (x: number, y: number) =>
    pixels.readUIntBE((y * FIELD_WIDTH + x) * 3, 3);
}

test('two turning routes leave a straight through verge at every orientation of a T junction', async () => {
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ] as const) {
    const cell = (along: number, branch: number) => ({
      x: 5 - dy * along + dx * branch,
      y: 5 + dx * along + dy * branch,
    });
    const paths = [-1, 1].map((side) => [
      cell(2 * side, 0),
      cell(side, 0),
      cell(0, 0),
      cell(0, 1),
      cell(0, 2),
    ]);
    const at = await boardPixels({ ...LEVELS[0]!, paths, terrain: [] });
    const mid = 5.5 * TILE;
    for (let s = -18; s <= 18; s++) {
      const x = mid - dy * s,
        y = mid + dx * s;
      assert.equal(at(x - dx * 12, y - dy * 12), mapInks['road-verge']);
      assert.equal(at(x - dx * 9, y - dy * 9), mapInks.road);
    }
  }
});

test('bridge and tunnel joints meet the staggered banks and leave the pavement open into a bend', async () => {
  const at = await boardPixels(LEVELS[2]!);
  for (let x = 80; x <= 215; x++) assert.equal(at(x, 420), mapInks.road);
  // The north and south bridge rails reach the diagonal west bank at different x's.
  for (const [x, y] of [
    [82, 404],
    [106, 435],
    [205, 404],
    [206, 435],
  ] as const)
    assert.equal(at(x, y), mapInks.rail);
  // Both ends of each tunnel trace open outward onto the slope.
  for (const [x, y] of [
    [204, 105],
    [204, 174],
    [235, 82],
    [235, 197],
  ] as const)
    assert.equal(at(x, y), mapInks['tunnel-mouth']);
  const curve = await boardPixels(LEVELS[1]!);
  for (const [x, y] of [
    [701, 294],
    [710, 297],
    [686, 312],
    [688, 319],
  ] as const)
    assert.equal(curve(x, y), mapInks.rail);
});

test('the three marked staircase cells bevel automatically and remain entirely unbuildable', () => {
  const sample = ['11110', '11110', '11100', '11100', '11000'];
  for (const [symbol, surface] of [
    ['~', 'river'],
    ['H', 'high'],
    ['h', 'low'],
  ] as const) {
    let rows = sample.map((row) =>
      row.replaceAll('1', symbol).replaceAll('0', '.'),
    );
    let corners = [
      { x: 3, y: 1 },
      { x: 2, y: 3 },
      { x: 1, y: 4 },
    ];
    let inner = { x: 0.25, y: 0.25 },
      outer = { x: 0.75, y: 0.75 };
    for (let rotation = 0; rotation < 4; rotation++) {
      const contours = terrainContours(rows, surface);
      const battle = new Battle({ ...LEVELS[0]!, terrain: rows, paths: [] });
      for (const cell of corners) {
        assert.ok(
          insideContours(contours, {
            x: cell.x + inner.x,
            y: cell.y + inner.y,
          }),
        );
        assert.ok(
          !insideContours(contours, {
            x: cell.x + outer.x,
            y: cell.y + outer.y,
          }),
        );
        assert.equal(battle.place(cell, 'subtract'), false);
      }
      rows = rows.map((_, y) =>
        rows
          .map((row) => row[y])
          .reverse()
          .join(''),
      );
      corners = corners.map((p) => ({ x: 4 - p.y, y: p.x }));
      inner = { x: 1 - inner.y, y: inner.x };
      outer = { x: 1 - outer.y, y: outer.x };
    }
  }
});

test('thin waterways stay continuous, point-contact islands and interior holes remain separate', () => {
  const rows = [
    '.......',
    '..~~~..',
    '.......',
    '...~~..',
    '...~~..',
    '.....~.',
    '.......',
  ];
  const river = terrainContours(rows, 'river');
  assert.ok(insideContours(river, { x: 3.5, y: 1.5 }));
  assert.ok(insideContours(river, { x: 5.5, y: 5.5 }));
  assert.ok(!insideContours(river, { x: 2.5, y: 2.5 }));
  const lake = terrainContours(
    [
      '.......',
      '.~~~~~.',
      '.~~~~~.',
      '.~~.~~.',
      '.~~~~~.',
      '.~~~~~.',
      '.......',
    ],
    'river',
  );
  assert.ok(!insideContours(lake, { x: 3.5, y: 3.5 }));
  assert.ok(insideContours(lake, { x: 3.5, y: 2.5 }));
});

test('the tunnel outline starts and ends at the same portals as the route artwork', () => {
  const level = LEVELS[1]!,
    battle = new Battle(level);
  const passages = battle.landscape.passages;
  const tunnel = passages[0]!.find((p) => p.kind === 'tunnel')!;
  const bridge = passages[0]!.find((p) => p.kind === 'bridge')!;
  battle.startWave();
  battle.tick();
  const elite = battle.enemies[0]!;
  for (const [distance, inside] of [
    [tunnel.start - 0.01, false],
    [tunnel.start, true],
    [tunnel.end - 0.01, true],
    [tunnel.end, false],
    [bridge.start + 0.25, false],
  ] as const) {
    const sprite = enemyPieces(
      [{ ...elite, ...routePoint(level.paths[0]!, distance), distance }],
      passages,
    );
    assert.equal(sprite.includes('data-underground="true"'), inside);
    assert.match(sprite, /精英 \+7/);
    assert.match(sprite, />7<tspan/);
  }
  const at = routePoint(level.paths[0]!, tunnel.start + 0.25);
  assert.ok(
    insideContours(battle.landscape.contours.high, {
      x: at.x + 0.5,
      y: at.y + 0.5,
    }),
  );
  for (let i = 0; i < 500 && elite.distance < tunnel.start; i++) battle.tick();
  assert.ok(elite.distance >= tunnel.start && elite.distance < tunnel.end);
  assert.ok(battle.place({ x: 4, y: 4 }, 'subtract'));
  battle.tick();
  assert.deepEqual(elite.label, ['6', '']);
  assert.match(enemyPieces([elite], passages), /data-underground="true"/);
});

test('building and selling recalculate from bases, conserve funds and respect all occupied cells', () => {
  const battle = new Battle(LEVELS[0]!);
  assert.ok(battle.place({ x: 3, y: 6 }, 'subtract'));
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
  assert.equal(battle.towerAt({ x: 3, y: 6 })!.value, 2);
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
  hp = 12,
  kind: EnemyKind = 'elite',
): Level {
  return {
    ...LEVELS[0]!,
    lives: 1,
    terrain: [],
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

test('each active tower fires exactly 30 simulation ticks apart while a target is in range', () => {
  assert.equal(30 * STEP, 1);
  for (const op of OPERATORS) {
    const base = op === 'modulus' ? null : 1;
    const level = shortLevel([{ x: 1, y: 1, op, base }], 128);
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

test('the five buildable operators have distinct zero and valueless starting states', () => {
  assert.deepEqual(
    OPERATORS.map((op) => [op, TOWERS[op].base]),
    [
      ['subtract', 1],
      ['add', 1],
      ['multiply', 0],
      ['divide', 0],
      ['modulus', null],
    ],
  );
  const battle = new Battle(shortLevel([]));
  const center = { x: 2, y: 2 };
  assert.ok(battle.place(center, 'divide'));
  assert.equal(battle.towerAt(center)!.targetMinimum, null);
  for (const x of [1, 3]) assert.ok(battle.place({ x, y: 2 }, 'add'));
  assert.equal(battle.towerAt(center)!.value, 2);
  assert.equal(minimumLabel(battle.towerAt(center)!.targetMinimum!), '4');
  assert.ok(battle.sell({ x: 1, y: 2 }));
  assert.equal(battle.towerAt(center)!.value, 1);
  assert.ok(battle.sell({ x: 3, y: 2 }));
  assert.equal(battle.towerAt(center)!.targetMinimum, null);
});

test('zero sources skip attacks and neighbor operations in either pass while still accepting buffs', () => {
  for (const op of ['add', 'subtract', 'multiply', 'divide'] as const) {
    const tower = { x: 2, y: 2, op, base: 0 };
    const battle = new Battle(shortLevel([tower]));
    battle.startWave();
    for (let i = 0; i < 15; i++) battle.tick();
    assert.equal(battle.towers[0]!.targetMinimum, null, op);
    assert.deepEqual(battle.enemies[0]!.label, ['12', '']);
    assert.equal(battle.effects.length, 0);
    for (const y of [2, 3]) {
      const [source, neighbor] = resolveTowers([
        tower,
        { x: 3, y, op: 'add', base: 3 },
      ]);
      assert.equal(neighbor!.value, 3);
      assert.equal(source!.value, 3);
    }
  }
  const diagonal = { x: 5, y: 5, op: 'add', base: 6 } as const;
  const [inactive, , preserved] = resolveTowers([
    { x: 4, y: 4, op: 'multiply', base: 1 },
    { x: 3, y: 4, op: 'subtract', base: 1 },
    diagonal,
  ]);
  assert.equal(inactive!.side, 0);
  assert.equal(preserved!.value, 6);
  const [activated, , , halved] = resolveTowers([
    { x: 4, y: 4, op: 'divide', base: 0 },
    { x: 3, y: 4, op: 'add', base: 1 },
    { x: 4, y: 3, op: 'add', base: 1 },
    diagonal,
  ]);
  assert.equal(activated!.side, 2);
  assert.equal(halved!.value, 3);
});

test('two adjacent subtraction towers cancel and selling one reactivates the other in combat', () => {
  const level = shortLevel([]);
  level.waves[0]!.speed = 0.05;
  const battle = new Battle(level);
  const first = { x: 1, y: 1 },
    second = { x: 2, y: 1 };
  assert.ok(battle.place(first, 'subtract'));
  assert.ok(battle.place(second, 'subtract'));
  assert.ok(
    battle.towers.every((t) => t.value === 0 && t.targetMinimum === null),
  );
  battle.startWave();
  battle.tick();
  assert.equal(battle.effects.length, 0);
  assert.ok(battle.sell(second));
  battle.tick();
  assert.deepEqual(battle.enemies[0]!.label, ['11', '']);
});

test('modulus takes absolute values before scaling and subtraction on neighbors and enemies', () => {
  const layout: Tower[] = [
    { x: 3, y: 3, op: 'add', base: -16 },
    { x: 3, y: 2, op: 'subtract', base: 1 },
    { x: 2, y: 3, op: 'multiply', base: -2 },
    { x: 3, y: 4, op: 'modulus', base: null },
  ];
  const resolved = resolveTowers(layout);
  assert.equal(resolved[0]!.value, -33);
  const modulus = resolved[3]!;
  assert.deepEqual(
    [modulus.base, modulus.side, modulus.value, modulus.operand],
    [null, null, null, null],
  );
  assert.notEqual(modulus.targetMinimum, null);
  assert.deepEqual(resolveTowers([...layout].reverse()).reverse(), resolved);
  const hp = new Health(-7.25);
  hp.hit('modulus', null);
  assert.deepEqual(hp.parts(), ['7', '.25']);
  hp.hit('modulus', null);
  assert.deepEqual(hp.parts(), ['7', '.25']);
  const battle = new Battle(
    shortLevel(
      [
        { x: 2, y: 2, op: 'subtract', base: 1 },
        { x: 3, y: 0, op: 'multiply', base: -2 },
        { x: 0, y: 3, op: 'modulus', base: null },
      ],
      -16,
    ),
  );
  battle.startWave();
  battle.tick();
  assert.deepEqual(
    battle.enemies.map((e) => [e.kind, e.label.join(''), e.distance]),
    [['elite', '−33', STEP]],
  );
});

test('shields absorb shrinking and sign-changing hits until exact HP strictly exceeds the threshold', () => {
  const hp = new Health(6, 8);
  for (const [op, value] of [
    ['subtract', 20],
    ['add', -1],
    ['multiply', -2],
    ['divide', -2],
    ['multiply', 0.5],
    ['divide', 2],
  ] as const) {
    assert.equal(hp.hit(op, value), 'blocked');
    assert.deepEqual(hp.parts(), ['6', '']);
  }
  assert.equal(hp.hit('modulus', null), 'hit');
  assert.equal(hp.hit('add', 2), 'hit');
  assert.ok(hp.shield);
  assert.equal(hp.hit('add', { numerator: 1n, denominator: 1000n }), 'broken');
  assert.equal(hp.shield, null);
  hp.hit('subtract', 8);
  assert.equal(hp.defeated('normal'), true);
  assert.ok(new Health(0.5, 2).defeated('normal') === false);
  for (const [op, value] of [
    ['multiply', 2],
    ['divide', 0.5],
    ['subtract', -5],
  ] as const) {
    const shield = new Health(6, 8);
    assert.equal(shield.hit(op, value), 'broken');
    assert.equal(shield.shield, null);
  }
});

test('absorbed hits consume a shot without promoting the enemy, and the next tower can hit after a break', () => {
  const level = shortLevel(
    [
      { x: 3, y: 0, op: 'multiply', base: -2 },
      { x: 0, y: 3, op: 'add', base: 3 },
      { x: 2, y: 3, op: 'subtract', base: 9 },
    ],
    6,
    'normal',
  );
  level.waves[0]!.groups[0]!.shield = 8;
  level.waves[0]!.groups[0]!.count = 2;
  const battle = new Battle(level);
  battle.startWave();
  battle.tick();
  assert.equal(battle.kills, 1);
  assert.equal(battle.funds, level.funds + 3);
  assert.deepEqual(
    battle.effects.map((e) => e.type),
    ['shot', 'blocked', 'shot', 'broken', 'shot', 'burst'],
  );
});

test('all three missions can be cleared through their regular building and wave controls', () => {
  type Build = [Operator, number, number];
  // The two addition towers power the zero-base divider from opposite sides.
  const divider = (
    x: number,
    y: number,
    axis: 'horizontal' | 'vertical',
  ): Build[] => {
    const dx = axis === 'horizontal' ? 1 : 0,
      dy = 1 - dx;
    return [
      ['add', x - dx, y - dy],
      ['divide', x, y],
      ['add', x + dx, y + dy],
    ];
  };
  const plans: Build[][] = [
    [
      ...divider(9, 6, 'vertical'),
      ...divider(13, 6, 'vertical'),
      ...divider(6, 5, 'vertical'),
      ['subtract', 11, 5],
      ['subtract', 17, 7],
      ['subtract', 11, 7],
      ['subtract', 13, 9],
      ['subtract', 9, 3],
      ['subtract', 15, 10],
    ],
    [
      ...divider(10, 5, 'vertical'),
      ...divider(4, 9, 'horizontal'),
      ...divider(10, 1, 'horizontal'),
      ['subtract', 14, 5],
      ['subtract', 15, 10],
    ],
    [
      ['add', 2, 3],
      ['add', 3, 2],
      ['add', 2, 2],
      ['modulus', 7, 9],
      ...divider(12, 6, 'horizontal'),
      ...divider(12, 8, 'horizontal'),
      ...divider(7, 3, 'vertical'),
      ...divider(4, 5, 'vertical'),
      ['subtract', 16, 6],
      ['subtract', 18, 5],
      ['subtract', 12, 4],
      ['subtract', 14, 3],
      ['subtract', 13, 10],
      ['subtract', 16, 8],
      ['subtract', 18, 2],
      ['subtract', 16, 2],
      ['subtract', 15, 10],
      ['subtract', 16, 4],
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
