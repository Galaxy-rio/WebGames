import {
  COLS,
  ROWS,
  TOWERS,
  type Cell,
  type EnemyKind,
  type Operator,
  type Tower,
} from './rules.ts';

export interface EnemyGroup {
  kind: EnemyKind;
  hp: number;
  count: number;
  route: number;
}
export interface Wave {
  groups: EnemyGroup[];
  interval: number;
  speed: number;
}
export interface Level {
  name: string;
  focus: string;
  hint: string;
  funds: number;
  lives: number;
  paths: Cell[][];
  towers: Tower[];
  waves: Wave[];
}

// Paths are stored as waypoints and expanded to one cell per step for collision and movement.
function path(...points: [number, number][]): Cell[] {
  let [x, y] = points[0]!;
  const cells = [{ x, y }];
  for (const [endX, endY] of points.slice(1)) {
    if (x !== endX && y !== endY)
      throw new Error('Roads must follow the grid.');
    while (x !== endX || y !== endY) {
      x += Math.sign(endX - x);
      y += Math.sign(endY - y);
      cells.push({ x, y });
    }
  }
  return cells;
}

const tower = (
  op: Operator,
  x: number,
  y: number,
  base: number = TOWERS[op].base,
): Tower => ({ op, x, y, base });
const group = (
  hp: number,
  count: number,
  kind: EnemyKind = 'normal',
  route = 0,
): EnemyGroup => ({ hp, count, kind, route });

export const LEVELS: Level[] = [
  {
    name: '折线前哨',
    focus: '单线防守',
    hint: '在弯道内侧建塔，可以多攻击几次。',
    funds: 60,
    lives: 6,
    paths: [
      path(
        [0, 4],
        [6, 4],
        [6, 11],
        [12, 11],
        [12, 3],
        [18, 3],
        [18, 12],
        [COLS - 1, 12],
      ),
    ],
    towers: [
      tower('subtract', 5, 6),
      tower('divide', 11, 7),
      tower('add', 10, 8),
    ],
    waves: [
      { groups: [group(8, 4), group(12, 3)], interval: 1.5, speed: 1.9 },
      { groups: [group(24, 5), group(36, 4)], interval: 1.25, speed: 2.1 },
      { groups: [group(48, 6), group(72, 4)], interval: 1.1, speed: 2.25 },
    ],
  },
  {
    name: '负数回廊',
    focus: '精英校准',
    hint: '初始六塔阵中，上排中间的加号塔每次命中会减去 29/7（约 4.14）。除法先缩小大数，正数用减法收尾，负数用加法收尾。',
    funds: 70,
    lives: 6,
    paths: [
      path(
        [2, 0],
        [2, 10],
        [9, 10],
        [9, 4],
        [16, 4],
        [16, 12],
        [22, 12],
        [22, ROWS - 1],
      ),
    ],
    towers: [
      tower('add', 4, 7),
      tower('add', 5, 7),
      tower('multiply', 6, 7),
      tower('subtract', 4, 8),
      tower('add', 5, 8, 3),
      tower('divide', 6, 8),
    ],
    waves: [
      {
        groups: [group(7, 3, 'elite'), group(-9, 3, 'elite')],
        interval: 1.8,
        speed: 2.0,
      },
      {
        groups: [group(25, 4), group(-24, 4, 'elite')],
        interval: 1.35,
        speed: 2.1,
      },
      {
        groups: [group(49, 5, 'elite'), group(-36, 4, 'elite')],
        interval: 1.2,
        speed: 2.2,
      },
    ],
  },
  {
    name: '双线汇流',
    focus: '双入口协防',
    hint: '两条路线共用后半段。在汇合处布置最后一道防线。',
    funds: 84,
    lives: 8,
    paths: [
      path(
        [0, 2],
        [6, 2],
        [6, 7],
        [13, 7],
        [13, 12],
        [19, 12],
        [19, 5],
        [23, 5],
      ),
      path(
        [0, 13],
        [6, 13],
        [6, 7],
        [13, 7],
        [13, 12],
        [19, 12],
        [19, 5],
        [23, 5],
      ),
    ],
    towers: [
      tower('subtract', 5, 5),
      tower('divide', 5, 10),
      tower('subtract', 14, 8),
    ],
    waves: [
      {
        groups: [group(14, 5), group(18, 5, 'normal', 1)],
        interval: 0.85,
        speed: 1.95,
      },
      {
        groups: [group(32, 6), group(-16, 5, 'elite', 1)],
        interval: 0.85,
        speed: 2.1,
      },
      {
        groups: [group(48, 6, 'elite'), group(-40, 6, 'elite', 1)],
        interval: 0.85,
        speed: 2.2,
      },
      {
        groups: [group(96, 8), group(-64, 7, 'elite', 1)],
        interval: 0.75,
        speed: 2.35,
      },
    ],
  },
];
