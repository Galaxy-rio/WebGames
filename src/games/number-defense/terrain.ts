import { cellKey, type Cell } from './rules.ts';
import type { Level } from './levels.ts';

export type Surface = 'river' | 'high' | 'low' | 'meadow';
export type Obstacle = 'river' | 'mountain' | 'tree';
export interface Passage {
  kind: 'bridge' | 'tunnel';
  start: number;
  end: number;
}
export const terrainNames = {
  river: '河流',
  mountain: '山地',
  tree: '树木',
} as const;
const symbols = { river: '~', high: 'H', low: 'h', meadow: ',' } as const;
type Contours = Record<Surface, Cell[][]>;

export function mixPoint(a: Cell, b: Cell, t: number): Cell {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

export function routePoint(path: readonly Cell[], distance: number): Cell {
  const index = Math.floor(distance);
  const a = path[index]!;
  return mixPoint(a, path[index + 1] ?? a, distance - index);
}

// Coordinates of outlines are grid corners. Continue border runs along their slope
// past the viewport so that neither a shoreline nor its shadow ends on the frame.
export function terrainContours(
  rows: readonly string[],
  surface: Surface,
): Cell[][] {
  const width = rows[0]?.length ?? 0,
    height = rows.length;
  if (!width) return [];
  const margin = 3;
  const stride = width + 2 * margin + 1;
  const key = (x: number, y: number) => (y + margin) * stride + x + margin;
  const point = (id: number): Cell => ({
    x: (id % stride) - margin,
    y: Math.floor(id / stride) - margin,
  });
  const filled = new Set<number>();
  for (const [y, row] of rows.entries()) {
    for (let x = 0; x < width; x++) {
      if (
        row[x] === symbols[surface] ||
        (surface === 'meadow' &&
          row[x] === 't' &&
          [row[x - 1], row[x + 1], rows[y - 1]?.[x], rows[y + 1]?.[x]].includes(
            ',',
          ))
      )
        filled.add(key(x, y));
    }
  }
  if (!filled.size) return [];
  function extend(
    start: number,
    stop: number,
    border: (i: number, depth: number) => number,
  ) {
    for (let i = start; i < stop; i++) {
      if (!filled.has(border(i, 0))) continue;
      const first = i;
      while (i + 1 < stop && filled.has(border(i + 1, 0))) i++;
      const leftStep = !filled.has(border(first, -1))
        ? -1
        : Number(first > start && filled.has(border(first - 1, -1)));
      const rightStep = !filled.has(border(i, -1))
        ? 1
        : -Number(i + 1 < stop && filled.has(border(i + 1, -1)));
      for (let d = 1; d <= margin; d++) {
        const left = Math.max(start, first + leftStep * d);
        const right = Math.min(stop - 1, i + rightStep * d);
        for (let j = left; j <= right; j++) filled.add(border(j, d));
      }
    }
  }
  extend(0, width, (x, d) => key(x, -d));
  extend(0, width, (x, d) => key(x, height - 1 + d));
  extend(-margin, height + margin, (y, d) => key(-d, y));
  extend(-margin, height + margin, (y, d) => key(width - 1 + d, y));

  const edges = new Map<number, number[]>();
  function addEdge(a: number, b: number) {
    const next = edges.get(a);
    if (next) next.push(b);
    else edges.set(a, [b]);
  }
  for (const id of filled) {
    const corners = [id, id + 1, id + stride + 1, id + stride];
    const outside = [-stride, 1, stride, -1].map(
      (offset) => !filled.has(id + offset),
    );
    // Two exposed adjacent sides make one diagonal across the occupied cell.
    // A one-cell straight, end cap or island retains its full width.
    const cut =
      outside.filter(Boolean).length === 2
        ? outside.findIndex((open, i) => open && outside[(i + 3) % 4])
        : -1;
    for (let i = 0; i < 4; i++) {
      const end = (i + 1) % 4;
      if (outside[i] && i !== cut && end !== cut)
        addEdge(corners[i]!, corners[end]!);
    }
    if (cut >= 0) addEdge(corners[(cut + 3) % 4]!, corners[(cut + 1) % 4]!);
  }

  const rings: Cell[][] = [];
  while (edges.size) {
    const start = edges.keys().next().value!;
    let id = start,
      previous = point(start);
    const ring: Cell[] = [];
    do {
      const at = point(id);
      ring.push(at);
      const choices = edges.get(id)!;
      // At a point contact, follow the rightmost turn to stay on this island.
      if (choices.length > 1) {
        const turn = (n: number) => {
          const next = point(n),
            dx = at.x - previous.x,
            dy = at.y - previous.y;
          return Math.atan2(
            dx * (next.y - at.y) - dy * (next.x - at.x),
            dx * (next.x - at.x) + dy * (next.y - at.y),
          );
        };
        choices.sort((a, b) => turn(a) - turn(b));
      }
      const next = choices.pop()!;
      if (!choices.length) edges.delete(id);
      previous = at;
      id = next;
    } while (id !== start);
    rings.push(
      ring.filter((p, i) => {
        const a = ring[(i + ring.length - 1) % ring.length]!,
          b = ring[(i + 1) % ring.length]!;
        return (p.x - a.x) * (b.y - p.y) !== (p.y - a.y) * (b.x - p.x);
      }),
    );
  }
  return rings;
}

export function insideContours(rings: Cell[][], p: Cell) {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[j]!,
        b = ring[i]!;
      if (
        a.y > p.y !== b.y > p.y &&
        p.x < a.x + ((p.y - a.y) * (b.x - a.x)) / (b.y - a.y)
      )
        inside = !inside;
    }
  }
  return inside;
}

function roadPassages(path: Cell[], contours: Contours): Passage[] {
  const result: Passage[] = [];
  // Straight grid roads meet horizontal, vertical and 45° banks at half-cell intervals.
  for (let start = 0; start < path.length - 1; start += 0.5) {
    const middle = routePoint(path, start + 0.25);
    const p = { x: middle.x + 0.5, y: middle.y + 0.5 };
    const kind = insideContours(contours.river, p)
      ? 'bridge'
      : insideContours(contours.high, p) || insideContours(contours.low, p)
        ? 'tunnel'
        : undefined;
    if (!kind) continue;
    const last = result.at(-1);
    if (last && last.kind === kind && last.end === start) last.end += 0.5;
    else result.push({ kind, start, end: start + 0.5 });
  }
  return result;
}

export function landscapeFor(level: Pick<Level, 'terrain' | 'paths'>) {
  const contours: Contours = {
    river: terrainContours(level.terrain, 'river'),
    high: terrainContours(level.terrain, 'high'),
    low: terrainContours(level.terrain, 'low'),
    meadow: terrainContours(level.terrain, 'meadow'),
  };
  const obstacles = new Map<number, Obstacle>(),
    trees: Cell[] = [];
  for (const [y, row] of level.terrain.entries()) {
    for (let x = 0; x < row.length; x++) {
      const cell = { x, y },
        code = row[x];
      if (code === 't') trees.push(cell);
      const kind =
        code === 't'
          ? 'tree'
          : code === '~'
            ? 'river'
            : code === 'H' || code === 'h'
              ? 'mountain'
              : undefined;
      if (kind) obstacles.set(cellKey(cell), kind);
    }
  }
  return {
    contours,
    obstacles,
    trees,
    passages: level.paths.map((path) => roadPassages(path, contours)),
  };
}
export type Landscape = ReturnType<typeof landscapeFor>;
