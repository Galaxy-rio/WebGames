import {
  COLS,
  ROWS,
  RANGE,
  TOWERS,
  cellKey,
  minimumLabel,
  numberParts,
  type Cell,
  type EnemyKind,
  type Health,
  type Operator,
  type ResolvedTower,
} from './rules.ts';
import type { Level } from './levels.ts';
import {
  insideContours,
  landscapeFor,
  mixPoint,
  routePoint,
  type Landscape,
  type Passage,
  type Surface,
} from './terrain.ts';
import type { Effect, Enemy } from './engine.ts';

export const TILE = 40;
export const FIELD_WIDTH = COLS * TILE;
export const FIELD_HEIGHT = ROWS * TILE;
const center = (n: number) => (n + 0.5) * TILE;
const ink = '#161a1d';
const move = (cell: Cell) => `translate(${center(cell.x)} ${center(cell.y)})`;
const coord = (cell: Cell) => `${center(cell.x)},${center(cell.y)}`;

const shells: Record<Operator, string> = {
  subtract: 'M-11-16H10L17-9V8L10 15H-10L-17 8V-9Z',
  add: 'M-13-15H13Q16-15 16-12V11Q16 14 13 14H-13Q-16 14-16 11V-12Q-16-15-13-15Z',
  multiply: 'M0-18L16-9V8L0 17L-16 8V-9Z',
  divide: 'M0-17A17 17 0 1 1 0 17A17 17 0 1 1 0-17Z',
  modulus: 'M-12-15H12L18-7V7L12 15H-12L-18 7V-7Z',
};
const marks: Record<Operator, string> = {
  subtract: '<path d="M-8 0H8"/>',
  add: '<path d="M-8 0H8M0-8V8"/>',
  multiply: '<path d="M-6-6L6 6M6-6L-6 6"/>',
  divide:
    '<path d="M-8 0H8"/><g fill="currentColor" stroke="none"><circle cy="-7" r="2.55"/><circle cy="7" r="2.55"/></g>',
  modulus: '<path d="M-9-7V7M9-7V7M-4-4L4 4M4-4L-4 4" stroke-width="2.8"/>',
};

export function svgNumber(
  parts: [string, string],
  x: number,
  y: number,
  size: number,
  fill = '#fff9ed',
) {
  return `<text x="${x}" y="${y}" text-anchor="middle" fill="${fill}" font-family="Arial, sans-serif" font-weight="900" font-size="${size}">${parts[0]}<tspan font-size="${size * 0.66}">${parts[1]}</tspan></text>`;
}

function towerPiece(op: Operator, value?: number | null, idle = false) {
  const color = idle ? '#8e9597' : TOWERS[op].color;
  const shape = shells[op];
  const label = value == null ? undefined : numberParts(value);
  const labelWidth = label
    ? Math.max(19, label[0].length * 8 + label[1].length * 5 + 6)
    : 0;
  return `<path d="${shape}" transform="translate(0 2.3)" fill="#0b0e10" stroke="#101315" stroke-width="4"/>
    <path d="${shape}" fill="${color}" stroke="${ink}" stroke-width="2.7"/>
    <path d="${shape}" fill="none" stroke="#fff" opacity=".49" stroke-width="1.2" transform="scale(.84)"/>
    <g transform="translate(0 ${label ? -3 : 0})" color="${ink}" stroke="currentColor" stroke-width="4.7" stroke-linecap="square">${marks[op]}</g>
    ${label ? `<rect x="${-labelWidth / 2}" y="6.6" width="${labelWidth}" height="14.6" rx="3.1" fill="#171b1d" stroke="${color}" stroke-width="1.1"/>${svgNumber(label, 0, 18.3, 14)}` : ''}`;
}

export function towerIcon(op: Operator, idle = false) {
  return `<svg viewBox="-21 -21 42 44" fill="none" aria-hidden="true">${towerPiece(op, undefined, idle)}</svg>`;
}

export function placedPieces(towers: readonly ResolvedTower[]) {
  return towers
    .map(
      (t) =>
        `<g transform="${move(t)}"><title>${TOWERS[t.op].name} ${numberParts(t.value).join('')}${t.targetMinimum === null ? '（停火）' : ''}</title>${towerPiece(t.op, t.value, t.targetMinimum === null)}</g>`,
    )
    .join('');
}

function bends(points: Cell[]) {
  return points.filter((_, i) => {
    if (i === 0 || i === points.length - 1) return true;
    const a = points[i - 1]!,
      b = points[i + 1]!;
    return a.x !== b.x && a.y !== b.y;
  });
}

const pixel = (p: Cell) =>
  Math.round(p.x * TILE * 100) / 100 + ',' + Math.round(p.y * TILE * 100) / 100;
const tileCenter = (p: Cell): Cell => ({ x: p.x + 0.5, y: p.y + 0.5 });

function fillets(points: Cell[], radius: number, closed: boolean) {
  return points.map((p, i) => {
    if (!closed && (i === 0 || i === points.length - 1))
      return { enter: p, p, leave: p };
    const prev = points[(i + points.length - 1) % points.length]!,
      next = points[(i + 1) % points.length]!;
    const before = Math.hypot(prev.x - p.x, prev.y - p.y),
      after = Math.hypot(next.x - p.x, next.y - p.y);
    const trim = Math.min(radius, before / 2, after / 2);
    return {
      enter: mixPoint(p, prev, trim / before),
      p,
      leave: mixPoint(p, next, trim / after),
    };
  });
}

function roundedPath(points: Cell[], radius: number, closed = false) {
  const corners = fillets(points, radius, closed);
  return (
    corners
      .map(
        ({ enter, p, leave }, i) =>
          (i ? 'L' : 'M') +
          pixel(enter) +
          (enter === p ? '' : 'Q' + pixel(p) + ' ' + pixel(leave)),
      )
      .join('') + (closed ? 'Z' : '')
  );
}

const roadRadius = 0.47;
const roadWidth = 21.5;
const vergeWidth = 26;
const samplesPerCell = 16;

function trackLines(level: Level) {
  const roads = level.paths.map(
    (path, i) =>
      `<path data-route="${i}" d="${roundedPath(bends(path).map(tileCenter), roadRadius)}"/>`,
  );
  const neighbors = new Map<number, Set<number>>();
  for (const path of level.paths) {
    for (const [i, cell] of path.entries()) {
      const key = cellKey(cell);
      const adjacent = neighbors.get(key) ?? new Set<number>();
      if (i > 0) adjacent.add(cellKey(path[i - 1]!));
      if (i + 1 < path.length) adjacent.add(cellKey(path[i + 1]!));
      neighbors.set(key, adjacent);
    }
  }
  // Two turning routes can form a T without either route going straight through it.
  // Carry the through road across the join to keep its outside verge straight.
  for (const [key, adjacent] of neighbors) {
    if (adjacent.size < 3) continue;
    const x = center(key % COLS),
      y = center(Math.floor(key / COLS));
    let d = '';
    if (adjacent.has(key - 1) && adjacent.has(key + 1))
      d += `M${x - TILE / 2},${y}h${TILE}`;
    if (adjacent.has(key - COLS) && adjacent.has(key + COLS))
      d += `M${x},${y - TILE / 2}v${TILE}`;
    roads.push(`<path data-junction="${key}" d="${d}"/>`);
  }
  return roads.join('');
}

export function mapPreview(level: Level) {
  const end = level.paths[0]!.at(-1)!;
  return `<svg viewBox="-48 -48 ${FIELD_WIDTH + 96} ${FIELD_HEIGHT + 96}" aria-hidden="true">
    <g fill="none" stroke="currentColor" stroke-width="28" stroke-linejoin="round" stroke-linecap="round">${trackLines(level)}</g>
    ${level.paths.map((p) => `<circle cx="${center(p[0]!.x)}" cy="${center(p[0]!.y)}" r="34" fill="currentColor"/>`).join('')}
    <g transform="${move(end)} rotate(45)"><rect x="-37" y="-37" width="74" height="74" fill="currentColor"/></g></svg>`;
}

const peakRadius = 0.29;
const bankRadius = 0.35;

function roundedOutline(ring: Cell[], radius: number) {
  return fillets(ring, radius, true).flatMap(({ enter, p, leave }) =>
    Array.from({ length: 9 }, (_, i) => {
      const t = i / 8;
      return mixPoint(mixPoint(enter, p, t), mixPoint(p, leave, t), t);
    }),
  );
}

function peakShadow(outlines: Cell[][]) {
  if (!outlines.length) return '';
  const shift = { x: 1.22, y: 1.45 };
  const far = (p: Cell): Cell => ({ x: p.x + shift.x, y: p.y + shift.y });
  const sides: string[] = [];
  for (const outline of outlines) {
    // Sweep the sun-facing silhouette to its far edge, including the rounded corners.
    outline.forEach((a, i) => {
      const b = outline[(i + 1) % outline.length]!;
      if ((b.x - a.x) * shift.y - (b.y - a.y) * shift.x > 0)
        sides.push(
          'M' +
            pixel(a) +
            'L' +
            pixel(b) +
            ' ' +
            pixel(far(b)) +
            ' ' +
            pixel(far(a)) +
            'Z',
        );
    });
  }
  return `<g data-shadow="peak" fill="var(--peak-shadow)" opacity="var(--peak-opacity)"><use href="#nd-high" transform="translate(${shift.x * TILE} ${shift.y * TILE})"/><path d="${sides.join('')}"/></g>`;
}

function mountain(kind: 'low' | 'high') {
  return `<g data-terrain="${kind}" clip-path="url(#nd-clip-${kind})"><title>${kind === 'high' ? '高山' : '低山'}</title>
    <use href="#nd-${kind}" fill="var(--mountain-${kind})"/>
    <use href="#nd-${kind}" fill="none" stroke="var(--mountain-shelf)" stroke-width="${kind === 'high' ? 29 : 16}"/>
    <use href="#nd-${kind}" fill="none" stroke="var(--mountain-edge)" stroke-width="${kind === 'high' ? 11 : 5}"/>
    <use href="#nd-${kind}" fill="url(#nd-earth)" opacity="${kind === 'high' ? 0.54 : 0.27}"/></g>`;
}

function treeCluster(cell: Cell) {
  const rotation = (((cell.x + cell.y) % 3) - 1) * 28;
  return `<g data-terrain="tree" transform="${move(cell)}"><title>树木 · 不可建造</title>
    <g transform="rotate(${rotation})"><g fill="var(--tree-shadow)" transform="translate(2.3 3.2)">
    <circle cx="-4.5" cy="-4" r="7.1"/><circle cx="5.6" cy="2" r="5.4"/><circle cx="-5.4" cy="7" r="4.5"/></g>
    <circle cx="-4.5" cy="-4" r="7.1" fill="var(--tree-crown)"/><circle cx="5.6" cy="2" r="5.4" fill="var(--tree-mid)"/>
    <circle cx="-5.4" cy="7" r="4.5" fill="var(--tree-bud)"/></g></g>`;
}

// Evaluate the same quadratic bend as the pavement, then offset along its normal.
function railFrame(route: Cell[], distance: number, side: number) {
  const index = Math.round(distance);
  const corner = route[index]!,
    before = route[index - 1],
    after = route[index + 1];
  let a: Cell, b: Cell, point: Cell;
  if (
    before &&
    after &&
    before.x !== after.x &&
    before.y !== after.y &&
    Math.abs(distance - index) < roadRadius
  ) {
    const t = (distance - index + roadRadius) / (2 * roadRadius);
    a = mixPoint(mixPoint(corner, before, roadRadius), corner, t);
    b = mixPoint(corner, mixPoint(corner, after, roadRadius), t);
    point = tileCenter(mixPoint(a, b, t));
  } else {
    const segment = Math.min(Math.floor(distance), route.length - 2);
    a = route[segment]!;
    b = route[segment + 1]!;
    point = tileCenter(routePoint(route, distance));
  }
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const tangent = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  const outward = { x: -side * tangent.y, y: side * tangent.x };
  const offset = (vergeWidth + roadWidth) / (4 * TILE);
  return {
    point: { x: point.x + offset * outward.x, y: point.y + offset * outward.y },
    tangent,
    outward,
  };
}

// A diagonal bank can meet the two sides of a road more than half a tile apart.
// Locate each rail's transitions on the visible, rounded terrain silhouette.
function railPassages(
  route: Cell[],
  side: number,
  surface: (p: Cell) => Passage['kind'] | undefined,
) {
  const kindAt = (d: number) => surface(railFrame(route, d, side).point);
  const last = route.length - 1;
  const spans: Passage[] = [];
  let start = 0,
    kind = kindAt(0);
  for (let i = 1; i <= last * samplesPerCell; i++) {
    let hi = i / samplesPerCell;
    const next = kindAt(hi);
    if (kind === next) continue;
    let lo = (i - 1) / samplesPerCell;
    for (let j = 0; j < 10; j++) {
      const middle = (lo + hi) / 2;
      if (kindAt(middle) === kind) lo = middle;
      else hi = middle;
    }
    const edge = (lo + hi) / 2;
    if (kind) spans.push({ start, end: edge, kind });
    start = edge;
    kind = next;
  }
  if (kind) spans.push({ start, end: last, kind });
  return spans;
}

function crossingRail(route: Cell[], side: number, span: Passage) {
  const frame = (d: number) => railFrame(route, d, side);
  const steps = Math.ceil((span.end - span.start) * samplesPerCell);
  const points = bends(
    Array.from(
      { length: steps + 1 },
      (_, i) => frame(span.start + (span.end - span.start) * (i / steps)).point,
    ),
  );
  const line = points.map(pixel).join('L');
  // The hook meets the rail tangentially and opens away from the lane on the land side.
  function joint(distance: number, direction: number) {
    const { point, tangent, outward } = frame(distance);
    const control = {
      x: point.x + tangent.x * direction * 0.15,
      y: point.y + tangent.y * direction * 0.15,
    };
    const lip = {
      x: control.x + outward.x * 0.1,
      y: control.y + outward.y * 0.1,
    };
    return { control: pixel(control), lip: pixel(lip) };
  }
  const entry = joint(span.start, -1),
    exit = joint(span.end, 1);
  const first = pixel(points[0]!),
    last = pixel(points.at(-1)!);
  const approach = span.start > 0 ? `M${entry.lip}Q${entry.control} ` : 'M';
  const departure =
    span.end < route.length - 1 ? `Q${exit.control} ${exit.lip}` : '';
  if (span.kind === 'bridge')
    return `<path d="${approach}${line}${departure}"/>`;
  // A short solid foot joins each portal to the dots regardless of dash phase.
  const inset = Math.min(0.065, (span.end - span.start) / 2);
  const mouths =
    (span.start > 0
      ? approach + first + 'L' + pixel(frame(span.start + inset).point)
      : '') +
    (departure
      ? 'M' + pixel(frame(span.end - inset).point) + 'L' + last + departure
      : '');
  return `<path d="M${line}" stroke="var(--tunnel-trace)" stroke-width="2.1" stroke-dasharray="1.5 5"/><path d="${mouths}" stroke="var(--tunnel-mouth)" stroke-width="3.5"/>`;
}

function crossings(level: Level, landscape: Landscape, peaks: Cell[][]) {
  const water = landscape.contours.river.map((r) =>
    roundedOutline(r, bankRadius),
  );
  const hills = landscape.contours.low.map((r) =>
    roundedOutline(r, bankRadius),
  );
  function surface(p: Cell) {
    if (insideContours(water, p)) return 'bridge';
    if (insideContours(hills, p) || insideContours(peaks, p)) return 'tunnel';
  }
  const pieces = { bridge: new Set<string>(), tunnel: new Set<string>() };
  level.paths.forEach((route, index) => {
    const passages = landscape.passages[index]!;
    if (!passages.length) return;
    for (const side of [-1, 1]) {
      for (const span of railPassages(route, side, surface)) {
        if (
          passages.some(
            (p) =>
              p.kind === span.kind && p.start < span.end && p.end > span.start,
          )
        )
          pieces[span.kind].add(crossingRail(route, side, span));
      }
    }
  });
  return `<g fill="none" stroke-linecap="round" stroke-linejoin="round">
    ${pieces.bridge.size ? `<g data-crossing="bridge" stroke="var(--rail)" stroke-width="3.3"><title>桥面</title>${[...pieces.bridge].join('')}</g>` : ''}
    ${pieces.tunnel.size ? `<g data-crossing="tunnel"><title>穿山隧道</title>${[...pieces.tunnel].join('')}</g>` : ''}</g>`;
}

function portal(cell: Cell, isCore: boolean, label: string, rotation = 0) {
  const color = isCore ? '#c8ed76' : '#ff9276';
  const align = cell.x < 2 ? 19 : cell.x > COLS - 3 ? -18 : 0;
  const top = cell.y === 0 ? 30 : -34;
  const piece = isCore
    ? `<path d="M0-18L16-11V1Q14 12 0 19Q-14 12-16 1V-11Z" fill="#bfe96c" stroke="#16251a" stroke-width="3"/><path d="M0-11L9-7V1Q8 7 0 12Q-8 7-9 1V-7Z" fill="#303f29"/><path d="M0-6L4 0L0 6L-4 0Z" fill="#edffaf"/>`
    : `<path d="M-12-15H10L17-8V9L10 16H-12L-17 10V-9Z" fill="#4d2f2b" stroke="#111619" stroke-width="3"/><path d="M-12-13H8L14-7V8L8 13H-12" fill="none" stroke="${color}" stroke-width="2.8"/><path d="M-9-7L-2 0L-9 7M0-7L7 0L0 7" fill="none" stroke="${color}" stroke-width="3.8"/>`;
  return `<g transform="${move(cell)}"><rect x="-18" y="-18" width="36" height="36" rx="5" fill="${color}" opacity=".16"/>
    <g transform="rotate(${rotation})">${piece}</g><g transform="translate(${align} ${top})"><rect x="-22" y="-8" width="44" height="16" rx="3" fill="#1b2020" stroke="${color}" stroke-opacity=".48"/>
    <text text-anchor="middle" y="3.8" fill="${color}" font-family="system-ui,sans-serif" font-size="10.8" font-weight="800">${label}</text></g></g>`;
}

export function fieldArtwork(level: Level, landscape = landscapeFor(level)) {
  const road = trackLines(level);
  const peaks = landscape.contours.high.map((ring) =>
    roundedOutline(ring, peakRadius),
  );
  const ends = new Map(level.paths.map((p) => [coord(p.at(-1)!), p.at(-1)!]));
  const xLabels = Array.from(
    { length: Math.ceil((COLS - 1) / 4) },
    (_, i) => 1 + 4 * i,
  )
    .map(
      (x) =>
        `<text x="${center(x)}" y="15">${String(x + 1).padStart(2, '0')}</text>`,
    )
    .join('');
  const yLabels = Array.from(
    { length: Math.ceil((ROWS - 2) / 4) },
    (_, i) => 2 + 4 * i,
  )
    .map(
      (y) =>
        `<text x="9" y="${center(y) + 3}">${String.fromCharCode(65 + y)}</text>`,
    )
    .join('');
  const surfaces: Surface[] = ['meadow', 'river', 'low', 'high'];
  const shapes = surfaces
    .map((kind) => {
      const radius =
        kind === 'high' ? peakRadius : kind === 'meadow' ? 0.48 : bankRadius;
      const d = landscape.contours[kind]
        .map((ring) => roundedPath(ring, radius, true))
        .join('');
      return `<path id="nd-${kind}" d="${d}" fill-rule="evenodd" clip-rule="evenodd"/>
      <clipPath id="nd-clip-${kind}"><use href="#nd-${kind}"/></clipPath>`;
    })
    .join('');
  return `<defs>${shapes}<g id="nd-road">${road}</g>
    <clipPath id="nd-board-clip"><rect width="${FIELD_WIDTH}" height="${FIELD_HEIGHT}"/></clipPath>
    <mask id="nd-ground-grid" maskUnits="userSpaceOnUse" x="0" y="0" width="${FIELD_WIDTH}" height="${FIELD_HEIGHT}">
      <rect width="100%" height="100%" fill="white"/>
      <g fill="black" stroke="black" stroke-width="3.4" stroke-linejoin="round"><use href="#nd-river"/><use href="#nd-low"/><use href="#nd-high"/></g></mask>
    <filter id="nd-bank-blur" x="-40" y="-40" width="${FIELD_WIDTH + 80}" height="${FIELD_HEIGHT + 80}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="4.8"/></filter>
    <pattern id="nd-earth" patternUnits="userSpaceOnUse" width="8" height="8"><circle cx="2" cy="2" r=".8" fill="var(--mountain-dot)"/><circle cx="6" cy="6" r=".65" fill="var(--mountain-dot)"/></pattern>
    <pattern id="nd-checker" patternUnits="userSpaceOnUse" width="80" height="80"><path d="M0 0h40v40H0zM40 40h40v40H40z" fill="var(--map-checker)"/></pattern>
    <pattern id="nd-grid" patternUnits="userSpaceOnUse" width="40" height="40"><path d="M40 .5H.5V40" fill="none" stroke="var(--map-grid)" stroke-width="1"/></pattern>
    <pattern id="nd-major" patternUnits="userSpaceOnUse" width="160" height="160"><path d="M76 80h8m-4-4v8" fill="none" stroke="var(--map-tick)" stroke-width="1.6"/></pattern></defs>
    <g clip-path="url(#nd-board-clip)">
    <rect width="${FIELD_WIDTH}" height="${FIELD_HEIGHT}" fill="var(--map-ground)"/>
    <use href="#nd-meadow" data-terrain="meadow" fill="var(--meadow)"/>
    <g mask="url(#nd-ground-grid)" data-layer="land-grid"><rect width="100%" height="100%" fill="url(#nd-checker)"/>
      <rect width="100%" height="100%" fill="url(#nd-grid)"/><rect width="100%" height="100%" fill="url(#nd-major)"/>
      <g font-family="Consolas,monospace" font-size="10" fill="var(--map-label)" opacity=".8">${xLabels}${yLabels}</g></g>
    <g data-terrain="river" clip-path="url(#nd-clip-river)"><title>河流</title><use href="#nd-river" fill="var(--river)"/>
      <use href="#nd-river" data-shadow="bank" fill="none" stroke="var(--bank-shadow)" stroke-width="12" filter="url(#nd-bank-blur)"/></g>
    ${peakShadow(peaks)}
    <g fill="none" stroke-linecap="round" stroke-linejoin="round">
      <g data-shadow="bridge" clip-path="url(#nd-clip-river)"><use href="#nd-road" transform="translate(2 3)" stroke="var(--bridge-shadow)" stroke-width="${vergeWidth + 1}"/></g>
      <use href="#nd-road" stroke="var(--road-verge)" stroke-width="${vergeWidth}"/>
      <use href="#nd-road" stroke="var(--road)" stroke-width="${roadWidth}"/></g>
    ${mountain('low')}${mountain('high')}${crossings(level, landscape, peaks)}${landscape.trees.map(treeCluster).join('')}
    ${level.paths.map((p, i) => portal(p[0]!, false, level.paths.length > 1 ? '入口 ' + (i + 1) : '入侵点', (Math.atan2(p[1]!.y - p[0]!.y, p[1]!.x - p[0]!.x) * 180) / Math.PI)).join('')}
    ${[...ends.values()].map((p) => portal(p, true, '核心')).join('')}</g>`;
}

export function fieldCursor(
  cell: Cell,
  op: Operator | undefined,
  ghost: boolean,
  invalid = false,
  idle = false,
) {
  if (!op)
    return `<rect x="${cell.x * TILE + 2}" y="${cell.y * TILE + 2}" width="36" height="36" rx="4" fill="none" stroke="#e8e4b2" stroke-width="2" stroke-dasharray="4 3"/>`;
  if (invalid)
    return `<g transform="${move(cell)}" fill="none" stroke="#ff897d" stroke-width="2"><rect x="-18" y="-18" width="36" height="36" rx="4"/><path d="m-5-5 10 10m0-10-10 10"/></g>`;
  const color = idle ? '#939b9e' : TOWERS[op].color;
  const r = RANGE * TILE;
  let neighbors = '';
  for (let dx = -1; dx <= 1; dx++)
    for (let dy = -1; dy <= 1; dy++) {
      if (dx || dy)
        neighbors += `<rect x="${dx * TILE - 18}" y="${dy * TILE - 18}" width="36" height="36" rx="2" fill="${color}" fill-opacity=".055" stroke="${color}" stroke-opacity=".28" stroke-dasharray="3 4"/>`;
    }
  return `<g transform="${move(cell)}"><circle r="${r}" fill="${color}" fill-opacity=".038" stroke="${color}" stroke-opacity=".58" stroke-width="1.5" stroke-dasharray="6 6"/>
    <path d="M-6 ${-r}h12M-6 ${r}h12M${-r} -6v12M${r} -6v12" fill="none" stroke="${color}" stroke-width="2.7"/>
    ${neighbors}<path d="M-20-12v-8h8m24 0h8v8m0 24v8h-8m-24 0h-8v-8" fill="none" stroke="${color}" stroke-width="2.5"/>
    ${ghost ? `<g opacity=".63">${towerPiece(op, undefined, idle)}</g>` : ''}</g>`;
}

export function enemyDescription(
  kind: EnemyKind,
  hp: Health,
  label = hp.parts(),
) {
  const value = (kind === 'elite' && !hp.negative ? '+' : '') + label.join('');
  if (hp.shield) return `护盾敌人 ${value}，盾值 ${minimumLabel(hp.shield)}`;
  return `${kind === 'elite' ? '精英' : '普通'} ${value}`;
}

function enemyBody(kind: EnemyKind, hp: Health, label: [string, string]) {
  const elite = kind === 'elite';
  const face = elite ? (hp.negative ? '#a7aeff' : '#eb9be7') : '#ff9276';
  const magnitude: [string, string] = [
    elite ? label[0].replace(/^−/, '') : label[0],
    label[1],
  ];
  const digits = magnitude[0].length + magnitude[1].length * 0.6;
  const body = elite
    ? '<path d="M-17-10L0-18L17-10V9L0 18L-17 9Z"/><path class="enemy-detail" d="M-12-7L0-13L12-7V6L0 13L-12 6Z" fill="none" stroke-width="1" opacity=".58"/>'
    : '<circle r="15.6"/><path class="enemy-detail" d="M-11-5q3-8 12-7" stroke-width="2" fill="none" opacity=".6"/>';
  let marker = '';
  if (hp.shield) {
    const shield = minimumLabel(hp.shield),
      w = Math.max(16, shield.length * 6.4 + 5);
    marker = `<g class="enemy-shield"><circle class="shield-back" r="22" fill="none" stroke="${ink}" stroke-width="5.8"/><circle r="22" fill="none" stroke="#8be6d5" stroke-width="3.8"/>
      <rect x="${-w / 2}" y="16.7" width="${w}" height="12.8" rx="4" fill="#233c3b" stroke="#8be6d5" stroke-width="1.1"/>${svgNumber([shield, ''], 0, 26.7, 10.8, '#d5fff5')}</g>`;
  } else if (elite) {
    marker = `<g class="enemy-sign" transform="translate(0 -15)"><rect x="-7.2" y="-6.2" width="14.4" height="12.4" rx="3.3" fill="${ink}" stroke="${face}" stroke-width="1.3"/><path d="M-3.6 0h7.2${hp.negative ? '' : 'M0-3.6v7.2'}" fill="none" stroke="${face}" stroke-width="2.5" stroke-linecap="round"/></g>`;
  }
  return `<g style="--enemy-face:${face}"><g class="enemy-shape" fill="${face}" stroke="${ink}" stroke-width="2.9">${body}</g>${svgNumber(magnitude, 0, 5, Math.min(16, 43 / digits), ink)}${marker}</g>`;
}

export function enemyIcon(kind: EnemyKind, hp: Health) {
  return `<svg class="enemy-token" viewBox="-26 -24 52 55" aria-hidden="true">${enemyBody(kind, hp, hp.parts())}</svg>`;
}

export function enemyPieces(
  enemies: readonly Enemy[],
  passages: readonly Passage[][],
) {
  const positions = new Map<string, number>();
  const used = new Map<string, number>();
  for (const enemy of enemies) {
    const key = coord(enemy);
    positions.set(key, (positions.get(key) ?? 0) + 1);
  }
  return enemies
    .map((e) => {
      const key = coord(e);
      const total = positions.get(key)!;
      const slot = used.get(key) ?? 0;
      used.set(key, slot + 1);
      const angle = (2 * Math.PI * slot) / total;
      const offset =
        total > 1
          ? `translate(${13 * Math.cos(angle)} ${13 * Math.sin(angle)}) scale(.77)`
          : '';
      const underground = passages[e.route]?.some(
        (p) =>
          p.kind === 'tunnel' && p.start <= e.distance && e.distance < p.end,
      );
      return `<g transform="${move(e)}"${underground ? ' data-underground="true"' : ''}><title>${enemyDescription(e.kind, e.health, e.label)}${underground ? '（隧道内）' : ''}</title><g transform="${offset}"><ellipse class="enemy-shadow" cy="10" rx="16" ry="9" opacity=".35"/>${enemyBody(e.kind, e.health, e.label)}</g></g>`;
    })
    .join('');
}

export function effectPieces(effects: readonly Effect[]) {
  return effects
    .map((e) => {
      if (e.type === 'shot')
        return `<g opacity="${1 - e.age / 0.17}"><path d="M${coord(e.from)}L${coord(e.to)}" fill="none" stroke="${e.color}" stroke-width="3.1"/><circle cx="${center(e.to.x)}" cy="${center(e.to.y)}" r="4.5" fill="#fff"/></g>`;
      const travel = e.age / 0.38;
      if (e.type === 'blocked' || e.type === 'broken') {
        const broken = e.type === 'broken';
        const radius = 22 + travel * (broken ? 13 : 3);
        return `<g transform="${move(e.to)}" opacity="${1 - travel}"><circle r="${radius}" fill="none" stroke="${e.color}" stroke-width="${broken ? 3 : 2}" ${broken ? 'stroke-dasharray="9 7"' : ''}/></g>`;
      }
      const r = 8 + 20 * travel;
      return `<g transform="${move(e.to)}" opacity="${1 - travel}" fill="${e.color}"><circle r="${r}" fill="none" stroke="${e.color}" stroke-width="2"/>${[17, 89, 162, 234, 306].map((a) => `<path transform="rotate(${a}) translate(${r + 3} 0)" d="m0-3 6 3-6 3Z"/>`).join('')}</g>`;
    })
    .join('');
}
