import {
  cellKey,
  Health,
  inBounds,
  promotesToElite,
  PRIORITY,
  RANGE,
  resolveTowers,
  TOWERS,
  type Cell,
  type EnemyKind,
  type Operator,
  type ResolvedTower,
  type Tower,
} from './rules.ts';
import type { EnemyGroup, Level } from './levels.ts';
import {
  landscapeFor,
  routePoint,
  terrainNames,
  type Landscape,
} from './terrain.ts';

const TICKS_PER_SECOND = 30;
export const STEP = 1 / TICKS_PER_SECOND;
export type Phase = 'build' | 'running' | 'paused' | 'won' | 'lost';
export interface Enemy extends Cell {
  kind: EnemyKind;
  health: Health;
  label: [string, string];
  route: number;
  distance: number;
  remaining: number;
}
export interface Effect {
  from: Cell;
  to: Cell;
  color: string;
  type: 'shot' | 'burst' | 'leak' | 'blocked' | 'broken';
  age: number;
}

function prepareTowers(towers: readonly Tower[]) {
  return resolveTowers(towers).sort(
    (a, b) => PRIORITY[a.op] - PRIORITY[b.op] || cellKey(a) - cellKey(b),
  );
}

export class Battle {
  readonly level: Level;
  readonly road: Set<number>;
  readonly landscape: Landscape;
  towers: ResolvedTower[];
  enemies: Enemy[] = [];
  effects: Effect[] = [];
  phase: Phase = 'build';
  wave = 0;
  kills = 0;
  lives: number;
  funds: number;
  private queue: EnemyGroup[] = [];
  private spawnIn = 0;
  private cooldownTicks = new Map<number, number>();

  constructor(level: Level) {
    this.level = level;
    this.lives = level.lives;
    this.funds = level.funds;
    this.road = new Set(level.paths.flat().map(cellKey));
    this.landscape = landscapeFor(level);
    this.towers = prepareTowers(level.towers);
  }

  get obstacles() {
    return this.landscape.obstacles;
  }

  terrainAt(cell: Cell) {
    const key = cellKey(cell);
    const obstacle = this.obstacles.get(key);
    if (this.road.has(key))
      return obstacle === 'river'
        ? '桥面'
        : obstacle === 'mountain'
          ? '隧道'
          : '道路';
    return obstacle ? terrainNames[obstacle] : '空地';
  }

  buildIssue(cell: Cell, op: Operator) {
    if (this.phase === 'won' || this.phase === 'lost') return '本关已结束';
    if (!inBounds(cell)) return '地图边界外不能建塔';
    const terrain = this.terrainAt(cell);
    if (terrain === '树木') return '树木占据了这格';
    if (terrain === '隧道') return '隧道内不能建塔';
    if (terrain !== '空地') return terrain + '上不能建塔';
    if (this.towerAt(cell)) return '这里已有防御塔';
    if (this.funds < TOWERS[op].cost) return '部署点不足';
    return '';
  }

  towerAt(cell: Cell) {
    return this.towers.find((t) => t.x === cell.x && t.y === cell.y);
  }

  place(cell: Cell, op: Operator) {
    if (this.buildIssue(cell, op)) return false;
    this.funds -= TOWERS[op].cost;
    const tower: Tower = { ...cell, op, base: TOWERS[op].base };
    this.towers = prepareTowers([...this.towers, tower]);
    return true;
  }

  sell(cell: Cell) {
    const tower = this.towerAt(cell);
    if (!tower || this.phase === 'won' || this.phase === 'lost') return false;
    this.funds += TOWERS[tower.op].cost;
    this.towers = prepareTowers(this.towers.filter((t) => t !== tower));
    this.cooldownTicks.delete(cellKey(cell));
    return true;
  }

  startWave() {
    if (this.phase !== 'build') return false;
    const wave = this.level.waves[this.wave]!;
    this.queue = [];
    // Interleave groups so both entrances and both signs take part from the start.
    for (let i = 0; i < Math.max(...wave.groups.map((g) => g.count)); i++) {
      for (const group of wave.groups)
        if (i < group.count) this.queue.push(group);
    }
    this.wave++;
    this.spawnIn = 0;
    this.cooldownTicks.clear();
    this.effects = [];
    this.phase = 'running';
    return true;
  }

  pause() {
    if (this.phase === 'running') this.phase = 'paused';
  }
  resume() {
    if (this.phase === 'paused') this.phase = 'running';
  }

  private defeat(kind: EnemyKind, at: Cell) {
    this.kills++;
    this.funds += kind === 'elite' ? 5 : 3;
    this.effects.push({
      from: at,
      to: at,
      color: '#fff3ad',
      type: 'burst',
      age: 0,
    });
  }

  private spawn(group: EnemyGroup) {
    const path = this.level.paths[group.route]!;
    const health = new Health(group.hp, group.shield);
    if (health.defeated(group.kind)) {
      this.defeat(group.kind, path[0]!);
      return;
    }
    this.enemies.push({
      ...path[0]!,
      kind: group.kind,
      health,
      label: health.parts(),
      route: group.route,
      distance: 0,
      remaining: path.length - 1,
    });
  }

  private shoot(tower: ResolvedTower) {
    const key = cellKey(tower);
    const remainingTicks = Math.max(0, (this.cooldownTicks.get(key) ?? 0) - 1);
    this.cooldownTicks.set(key, remainingTicks);
    if (remainingTicks > 0 || tower.targetMinimum === null) return;
    let target: Enemy | undefined;
    for (const enemy of this.enemies) {
      const dx = tower.x - enemy.x;
      const dy = tower.y - enemy.y;
      if (
        dx * dx + dy * dy <= RANGE * RANGE &&
        (!target || enemy.remaining < target.remaining) &&
        enemy.health.meetsMinimum(tower.targetMinimum)
      )
        target = enemy;
    }
    if (!target) return;
    this.cooldownTicks.set(key, TICKS_PER_SECOND);
    const to = { x: target.x, y: target.y };
    this.effects.push({
      from: tower,
      to,
      color: TOWERS[tower.op].color,
      type: 'shot',
      age: 0,
    });
    const hit = target.health.hit(tower.op, tower.operand);
    if (hit !== 'hit') {
      this.effects.push({ from: to, to, color: '#94f0df', type: hit, age: 0 });
      if (hit === 'blocked') return;
    }
    if (promotesToElite(tower.op, tower.operand)) target.kind = 'elite';
    if (target.health.defeated(target.kind)) {
      this.enemies.splice(this.enemies.indexOf(target), 1);
      this.defeat(target.kind, to);
    } else target.label = target.health.parts();
  }

  tick() {
    if (this.phase !== 'running') return;
    const wave = this.level.waves[this.wave - 1]!;
    for (const effect of this.effects) effect.age += STEP;
    this.effects = this.effects.filter(
      (e) => e.age < (e.type === 'shot' ? 0.17 : 0.38),
    );
    this.spawnIn -= STEP;
    if (this.spawnIn <= 0 && this.queue.length) {
      this.spawn(this.queue.shift()!);
      this.spawnIn += wave.interval;
    }
    for (const tower of this.towers) this.shoot(tower);
    for (const enemy of this.enemies) {
      const path = this.level.paths[enemy.route]!;
      enemy.distance += wave.speed * STEP;
      enemy.remaining = path.length - 1 - enemy.distance;
      if (enemy.remaining <= 0) {
        const to = path[path.length - 1]!;
        this.lives = Math.max(0, this.lives - (enemy.kind === 'elite' ? 2 : 1));
        this.effects.push({
          from: to,
          to,
          color: '#ff786a',
          type: 'leak',
          age: 0,
        });
      } else {
        const position = routePoint(path, enemy.distance);
        enemy.x = position.x;
        enemy.y = position.y;
      }
    }
    this.enemies = this.enemies.filter((e) => e.remaining > 0);
    if (this.lives === 0) this.phase = 'lost';
    else if (!this.queue.length && !this.enemies.length) {
      this.phase = this.wave === this.level.waves.length ? 'won' : 'build';
      if (this.phase === 'build') this.funds += 12;
    }
    if (this.phase !== 'running') this.effects = [];
  }
}
