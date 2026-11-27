import { COLS, ROWS, type Cell, type EnemyKind, type Tower } from './rules.ts';

export interface EnemyGroup {
  kind: EnemyKind;
  hp: number;
  count: number;
  route: number;
  shield?: number;
}
export interface Wave {
  groups: EnemyGroup[];
  interval: number;
  speed: number;
}
export interface Level {
  name: string;
  accent: { light: string; dark: string };
  focus: string;
  hint: string;
  funds: number;
  lives: number;
  paths: Cell[][];
  // One character per square: . ground, , meadow, ~ river, h hill, H high mountain, t trees.
  terrain: string[];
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

const group = (
  hp: number,
  count: number,
  kind: EnemyKind = 'normal',
  route = 0,
): EnemyGroup => ({ hp, count, kind, route });

const shielded = (
  hp: number,
  shield: number,
  count: number,
  route = 0,
): EnemyGroup => ({ ...group(hp, count, 'normal', route), shield });

export const LEVELS: Level[] = [
  {
    name: '折线前哨',
    accent: { light: '#659778', dark: '#84d4bd' },
    focus: '河湾防守',
    hint: '第二波会出现护盾敌人。试试在入口用加号塔破盾，在下一个弯道用减号塔收尾。',
    funds: 5000,
    lives: 6,
    paths: [
      path(
        [0, 2],
        [5, 2],
        [5, 8],
        [10, 8],
        [10, 3],
        [15, 3],
        [15, 9],
        [COLS - 1, 9],
      ),
    ],
    terrain: [
      ',,,,......~~~....,,,',
      ',,t......~~~.t....,,',
      ',,......~~~.........',
      '.......~~...........',
      ',,.....~~.......HH..',
      ',,,....~~......HHH..',
      '.,t,...~~.....HHH...',
      '..,,...~~......HH.t,',
      '.......~~~.,,,.....,',
      'h.......~~~,t,,.....',
      'hh.......~~~,,,.....',
      'hh........~~~.......',
    ],
    towers: [],
    waves: [
      { groups: [group(8, 4), group(12, 3)], interval: 1.5, speed: 1.9 },
      { groups: [group(24, 5), shielded(6, 8, 4)], interval: 1.25, speed: 2.1 },
      { groups: [group(48, 6), group(72, 4)], interval: 1.1, speed: 2.25 },
    ],
  },
  {
    name: '负数回廊',
    accent: { light: '#cc5c8a', dark: '#ec88b1' },
    focus: '精英校准',
    hint: '除法先缩小大数，正数用减法收尾，负数用加法收尾。',
    funds: 5000,
    lives: 6,
    paths: [
      path(
        [2, 0],
        [2, 8],
        [7, 8],
        [7, 2],
        [13, 2],
        [13, 7],
        [17, 7],
        [17, ROWS - 1],
      ),
    ],
    terrain: [
      '....,,,,.........hhh',
      '....,,t,..........hh',
      '...,t,,.............',
      'HH..,,............~~',
      'HHH..............~~~',
      'HHHH............~~~.',
      '.HH............~~~..',
      '...............~~~..',
      '........,,,...~~~.t,',
      ',,......,t,,.~~~...,',
      ',,t......,,,~~~.....',
      ',,,,.......~~~......',
    ],
    towers: [],
    waves: [
      {
        groups: [group(7, 3, 'elite'), group(-9, 3, 'elite')],
        interval: 1.8,
        speed: 2.0,
      },
      {
        groups: [shielded(8, 12, 4), group(-24, 4, 'elite')],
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
    accent: { light: '#748dc2', dark: '#a4b6ef' },
    focus: '双入口协防',
    hint: '北线先来护盾敌人，南线会出现负数精英。可在两路汇合前分别用加号塔和模长塔处理。',
    funds: 5000,
    lives: 8,
    paths: [
      path(
        [0, 1],
        [5, 1],
        [5, 5],
        [10, 5],
        [10, 9],
        [15, 9],
        [15, 3],
        [COLS - 1, 3],
      ),
      path(
        [0, 10],
        [5, 10],
        [5, 5],
        [10, 5],
        [10, 9],
        [15, 9],
        [15, 3],
        [COLS - 1, 3],
      ),
    ],
    terrain: [
      '.......,,,,.........',
      '.......,t,..,,,.....',
      ',,...hh.,..,t,,.....',
      ',t,.hhh.....,,......',
      ',,,..hh.............',
      ',,..................',
      '~~................HH',
      '~~~....,t........HHH',
      '.~~~...,,,.......HHH',
      '..~~~...,,........HH',
      '..~~~............,t,',
      '...~~~..........,,,,',
    ],
    towers: [],
    waves: [
      {
        groups: [shielded(6, 9, 5), group(18, 5, 'normal', 1)],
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
        groups: [shielded(16, 22, 4), group(96, 4), group(-64, 7, 'elite', 1)],
        interval: 0.75,
        speed: 2.35,
      },
    ],
  },
];
