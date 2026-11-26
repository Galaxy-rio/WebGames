import {
  COLS,
  ROWS,
  RANGE,
  TOWERS,
  numberParts,
  type Cell,
  type Operator,
  type ResolvedTower,
} from './rules.ts';
import type { Level } from './levels.ts';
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
  root: 'M0-18L18 0L0 18L-18 0Z',
  modulus: 'M-12-15H12L18-7V7L12 15H-12L-18 7V-7Z',
};
const marks: Record<Operator, string> = {
  subtract: '<path d="M-8 0H8"/>',
  add: '<path d="M-8 0H8M0-8V8"/>',
  multiply: '<path d="M-6-6L6 6M6-6L-6 6"/>',
  divide:
    '<path d="M-8 0H8"/><g fill="currentColor" stroke="none"><circle cy="-7" r="2.55"/><circle cy="7" r="2.55"/></g>',
  root: '<path d="M-10 0h4l3 6 5-13h8" stroke-width="3.6" stroke-linejoin="round"/>',
  modulus: '<path d="M-9-7V7M9-7V7M-4-4H4L-4 4H4" stroke-width="2.8"/>',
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

function bends(path: Cell[]) {
  return path.filter((_, i) => {
    if (i === 0 || i === path.length - 1) return true;
    const prev = path[i - 1]!,
      next = path[i + 1]!;
    return prev.x !== next.x && prev.y !== next.y;
  });
}

export function mapPreview(level: Level) {
  const tracks = level.paths
    .map((p) => `<polyline points="${bends(p).map(coord).join(' ')}"/>`)
    .join('');
  const end = level.paths[0]!.at(-1)!;
  return `<svg viewBox="-55 -25 1070 690" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <g fill="none" stroke="currentColor" stroke-width="34" stroke-linejoin="round" stroke-linecap="square">${tracks}</g>
    ${level.paths.map((p) => `<circle cx="${center(p[0]!.x)}" cy="${center(p[0]!.y)}" r="34" fill="currentColor"/>`).join('')}
    <g transform="${move(end)} rotate(45)"><rect x="-37" y="-37" width="74" height="74" fill="currentColor"/></g></svg>`;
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

export function fieldArtwork(level: Level) {
  const road = level.paths
    .map((p) => `<polyline points="${bends(p).map(coord).join(' ')}"/>`)
    .join('');
  const arrows = new Map<string, string>();
  for (const path of level.paths) {
    const points = bends(path);
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]!,
        b = points[i]!;
      const dx = Math.sign(b.x - a.x),
        dy = Math.sign(b.y - a.y);
      const length = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
      for (let n = 2; n < length; n += 3) {
        const pos = { x: a.x + dx * n, y: a.y + dy * n };
        arrows.set(
          coord(pos),
          `<path transform="${move(pos)} rotate(${(Math.atan2(dy, dx) * 180) / Math.PI})" d="m-4-6 6 6-6 6" fill="none" stroke="#d2cf9c" stroke-opacity=".82" stroke-width="2.9"/>`,
        );
      }
    }
  }
  const ends = new Map(level.paths.map((p) => [coord(p.at(-1)!), p.at(-1)!]));
  const xLabels = [1, 5, 9, 13, 17, 21]
    .map(
      (x) =>
        `<text x="${center(x)}" y="15">${String(x + 1).padStart(2, '0')}</text>`,
    )
    .join('');
  const yLabels = [2, 6, 10, 14]
    .map(
      (y) =>
        `<text x="9" y="${center(y) + 3}">${String.fromCharCode(65 + y)}</text>`,
    )
    .join('');
  return `<defs>
    <pattern id="nd-grid" patternUnits="userSpaceOnUse" width="40" height="40"><rect width="40" height="40" fill="#292d30"/><path d="M40 .5H.5V40" fill="none" stroke="#383d3e" stroke-width="1"/></pattern>
    <pattern id="nd-major" patternUnits="userSpaceOnUse" width="160" height="160"><rect width="80" height="80" fill="#fff" opacity=".017"/><rect x="80" y="80" width="80" height="80" fill="#fff" opacity=".017"/><path d="M76 80h8m-4-4v8" stroke="#68716e" stroke-width="1.4" opacity=".53"/></pattern>
    <pattern id="nd-lane" patternUnits="userSpaceOnUse" width="9" height="9"><path d="m0 9 9-9" stroke="#bbbd9d" opacity=".065" stroke-width="2"/></pattern></defs>
    <rect width="${FIELD_WIDTH}" height="${FIELD_HEIGHT}" fill="url(#nd-grid)"/><rect width="100%" height="100%" fill="url(#nd-major)"/>
    <g fill="none" stroke-linejoin="round" stroke-linecap="square">
      <g stroke="#15191a" stroke-width="42">${road}</g><g stroke="#7c8070" stroke-width="38">${road}</g>
      <g stroke="#4e524e" stroke-width="35">${road}</g><g stroke="url(#nd-lane)" stroke-width="34">${road}</g>
      <g stroke="#c2c0a1" opacity=".42" stroke-width="1.5" stroke-dasharray="4 9" stroke-linecap="butt">${road}</g></g>
    ${[...arrows.values()].join('')}
    <g font-family="Consolas,monospace" font-size="10" fill="#838c88" opacity=".74">${xLabels}${yLabels}</g>
    ${level.paths
      .map((p, i) =>
        portal(
          p[0]!,
          false,
          level.paths.length > 1 ? '入口 ' + (i + 1) : '入侵点',
          (Math.atan2(p[1]!.y - p[0]!.y, p[1]!.x - p[0]!.x) * 180) / Math.PI,
        ),
      )
      .join('')}
    ${[...ends.values()].map((p) => portal(p, true, '核心')).join('')}`;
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
    ${ghost ? `<g opacity=".63">${towerPiece(op)}</g>` : ''}</g>`;
}

export function enemyPieces(enemies: readonly Enemy[]) {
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
      const complex = e.health.complex;
      const color = complex
        ? '#80e9eb'
        : e.health.negative
          ? '#a7aeff'
          : e.kind === 'elite'
            ? '#eb9be7'
            : '#ff9276';
      const body = complex
        ? '<path d="M0-19L20 0L0 19L-20 0Z"/><path d="M-12-1l11-11m2 24L12 1" fill="none" stroke-width="1.3"/>'
        : e.kind === 'elite'
          ? '<path d="M-17-10L0-18L17-10V9L0 18L-17 9Z"/><path d="M-12-7L0-13L12-7V6L0 13L-12 6Z" fill="none" stroke-width="1" opacity=".58"/>'
          : '<circle r="15.6"/><path d="M-11-5q3-8 12-7" stroke-width="2" fill="none" opacity=".6"/>';
      const digits = e.label[0].length + e.label[1].length * 0.6;
      const size = Math.min(16, 43 / digits);
      const text = complex
        ? svgNumber(
            [
              e.label[0].replace(
                /(\.\d+)/g,
                `<tspan font-size="${size * 0.66}">$1</tspan>`,
              ),
              '',
            ],
            0,
            5,
            size,
            ink,
          )
        : svgNumber(e.label, 0, 5, size, ink);
      const count = e.roots ? (e.roots.end - e.roots.start).toString() : '';
      const badge = count
        ? svgNumber(
            [
              '×' +
                (count.length > 4
                  ? count[0] + 'e' + (count.length - 1)
                  : count),
              '',
            ],
            0,
            -16,
            11,
          )
        : '';
      return `<g transform="${move(e)}"><title>${complex ? '复数' : e.kind === 'elite' ? '精英' : '普通'} ${e.label.join('')}${count ? ' ×' + count : ''}</title><g transform="${offset}"><ellipse cy="10" rx="16" ry="9" opacity=".35"/><g fill="${color}" stroke="${ink}" stroke-width="2.9">${body}</g>${text}${badge}</g></g>`;
    })
    .join('');
}

export function effectPieces(effects: readonly Effect[]) {
  return effects
    .map((e) => {
      if (e.type === 'shot')
        return `<g opacity="${1 - e.age / 0.17}"><path d="M${coord(e.from)}L${coord(e.to)}" fill="none" stroke="${e.color}" stroke-width="3.1"/><circle cx="${center(e.to.x)}" cy="${center(e.to.y)}" r="4.5" fill="#fff"/></g>`;
      const travel = e.age / 0.38;
      const r = 8 + 20 * travel;
      return `<g transform="${move(e.to)}" opacity="${1 - travel}" fill="${e.color}"><circle r="${r}" fill="none" stroke="${e.color}" stroke-width="2"/>${[17, 89, 162, 234, 306].map((a) => `<path transform="rotate(${a}) translate(${r + 3} 0)" d="m0-3 6 3-6 3Z"/>`).join('')}</g>`;
    })
    .join('');
}
