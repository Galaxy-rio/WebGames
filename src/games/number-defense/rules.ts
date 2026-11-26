import {
  absolute,
  applyArithmetic,
  fromNumber,
  numericValue,
  realRoot,
  zero,
  type Fraction,
} from './numbers.ts';
export { Health } from './health.ts';

export const COLS = 24;
export const ROWS = 16;
export const RANGE = 4;

export const TOWERS = {
  subtract: {
    name: '减号塔',
    sign: '−',
    base: 1,
    cost: 12,
    color: '#5fe1c4',
    action: '减去',
  },
  add: {
    name: '加号塔',
    sign: '+',
    base: 1,
    cost: 14,
    color: '#ffca66',
    action: '加上',
  },
  multiply: {
    name: '乘号塔',
    sign: '×',
    base: 2,
    cost: 24,
    color: '#c09aff',
    action: '乘以',
  },
  divide: {
    name: '除号塔',
    sign: '÷',
    base: 2,
    cost: 20,
    color: '#76baff',
    action: '除以',
  },
  root: {
    name: '根号塔',
    sign: '√',
    base: 2,
    cost: 32,
    color: '#ff9eaa',
    action: '开方',
  },
  modulus: {
    name: '模长塔',
    sign: '|z|',
    base: null,
    cost: 28,
    color: '#9de8ef',
    action: '取模长',
  },
} as const;

export type Operator = keyof typeof TOWERS;
export const OPERATORS = Object.keys(TOWERS) as Operator[];
export const PRIORITY: Record<Operator, number> = {
  modulus: 0,
  root: 1,
  multiply: 2,
  divide: 2,
  add: 3,
  subtract: 3,
};
export type EnemyKind = 'normal' | 'elite';
export interface Cell {
  x: number;
  y: number;
}
export interface Tower extends Cell {
  op: Operator;
  base: number | null;
}
export interface ResolvedTower extends Tower {
  side: number | null;
  value: number | null;
  /** Exact second-pass result used for hits, including repeating fractions. */
  operand: Fraction | null;
  /** Minimum absolute HP a target needs. A null minimum means the tower is idle. */
  targetMinimum: Fraction | null;
}

export function promotesToElite(op: Operator, value: number | Fraction | null) {
  return (
    (op === 'multiply' || op === 'divide') &&
    value !== null &&
    (typeof value === 'number' ? value < 0 : value.numerator < 0n)
  );
}

export function targetMinimum(
  op: Operator,
  value: number | Fraction | null,
): Fraction | null {
  if (op === 'modulus') return zero;
  if (value === null) return null;
  if (op === 'add' || op === 'subtract') return zero;
  const { numerator, denominator } =
    typeof value === 'number' ? fromNumber(value) : value;
  if (op === 'root') return numerator < denominator ? null : zero;
  if (numerator === 0n) return null;
  const nSquared = numerator * numerator;
  const dSquared = denominator * denominator;
  return op === 'divide'
    ? { numerator: nSquared, denominator: dSquared }
    : { numerator: dSquared, denominator: nSquared };
}

// Show a short exact decimal when possible, and an exact fraction otherwise.
export function minimumLabel({ numerator, denominator }: Fraction): string {
  const whole = numerator / denominator;
  let rest = numerator % denominator;
  let digits = '';
  while (rest !== 0n && digits.length < 4) {
    rest *= 10n;
    digits += String(rest / denominator);
    rest %= denominator;
  }
  if (rest !== 0n) return `${numerator}/${denominator}`;
  return digits ? `${whole}.${digits}` : String(whole);
}

export function cellKey({ x, y }: Cell) {
  return y * COLS + x;
}
export function inBounds({ x, y }: Cell) {
  return (
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    x >= 0 &&
    y >= 0 &&
    x < COLS &&
    y < ROWS
  );
}

const sides = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
] as const;
const corners = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
] as const;

// Every neighbor reads the same frozen snapshot. The modulus tower acts as a
// unary operator and never receives a number from its own neighbors.
function influencePass(
  towers: readonly Tower[],
  input: readonly (Fraction | null)[],
  byCell: ReadonlyMap<number, number>,
  offsets: typeof sides | typeof corners,
) {
  return towers.map((tower, i) => {
    let result = input[i] ?? null;
    if (result === null) return null;
    const neighbors: number[] = [];
    for (const [dx, dy] of offsets) {
      const cell = { x: tower.x + dx, y: tower.y + dy };
      if (!inBounds(cell)) continue;
      const index = byCell.get(cellKey(cell));
      if (index !== undefined) neighbors.push(index);
    }
    neighbors.sort(
      (a, b) =>
        PRIORITY[towers[a]!.op] - PRIORITY[towers[b]!.op] ||
        cellKey(towers[a]!) - cellKey(towers[b]!),
    );
    for (const neighbor of neighbors) {
      const op = towers[neighbor]!.op;
      const source = input[neighbor];
      if (op === 'modulus') result = absolute(result);
      else if (source) {
        result =
          op === 'root'
            ? (realRoot(result, source) ?? result)
            : applyArithmetic(result, op, source);
      }
    }
    return result;
  });
}

export function resolveTowers(towers: readonly Tower[]): ResolvedTower[] {
  const byCell = new Map(towers.map((tower, i) => [cellKey(tower), i]));
  const bases = towers.map((t) =>
    t.op === 'modulus' || t.base === null ? null : fromNumber(t.base),
  );
  const side = influencePass(towers, bases, byCell, sides);
  const final = influencePass(towers, side, byCell, corners);
  return towers.map((tower, i) => {
    const operand = final[i] ?? null;
    const adjacent = side[i];
    return {
      ...tower,
      base: tower.op === 'modulus' ? null : tower.base,
      side: adjacent ? numericValue(adjacent) : null,
      value: operand ? numericValue(operand) : null,
      operand,
      targetMinimum: targetMinimum(tower.op, operand),
    };
  });
}

/** Split a tower label into its large integer and smaller fractional text. */
export function numberParts(value: number | null): [string, string] {
  if (value === null) return ['', ''];
  if (!Number.isFinite(value)) return [value < 0 ? '−∞' : '∞', ''];
  const sign = value < 0 ? '−' : '';
  const absolute = Math.abs(value);
  if (absolute >= 100000 || (absolute > 0 && absolute < 0.01)) {
    const [mantissa, exponent] = absolute.toExponential(2).split('e');
    return [sign + mantissa![0], mantissa!.slice(1) + 'e' + Number(exponent)];
  }
  const whole = Math.trunc(absolute);
  const hundredths = Math.min(99, Math.floor((absolute - whole) * 100 + 1e-9));
  const fraction = hundredths
    ? '.' + String(hundredths).padStart(2, '0').replace(/0$/, '')
    : '';
  return [sign + whole, fraction];
}
