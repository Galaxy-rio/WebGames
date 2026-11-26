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
} as const;

export type Operator = keyof typeof TOWERS;
export const OPERATORS = Object.keys(TOWERS) as Operator[];
export type EnemyKind = 'normal' | 'elite';
export interface Cell {
  x: number;
  y: number;
}
export interface Tower extends Cell {
  op: Operator;
  base: number;
}
export interface ResolvedTower extends Tower {
  side: number;
  value: number;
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

// Each pass reads only the completed input snapshot, including its fractions.
function influencePass(
  towers: readonly Tower[],
  input: readonly number[],
  offsets: typeof sides | typeof corners,
) {
  const byCell = new Map(towers.map((tower, i) => [cellKey(tower), i]));
  return towers.map((tower, i) => {
    let numerator = input[i]!;
    let denominator = 1;
    let addition = 0;
    for (const [dx, dy] of offsets) {
      const cell = { x: tower.x + dx, y: tower.y + dy };
      if (!inBounds(cell)) continue;
      const index = byCell.get(cellKey(cell));
      if (index === undefined) continue;
      const op = towers[index]!.op;
      const source = input[index]!;
      if (source === 0) continue;
      switch (op) {
        case 'multiply':
          numerator *= source;
          break;
        case 'divide':
          denominator *= source;
          break;
        case 'add':
          addition += source;
          break;
        case 'subtract':
          addition -= source;
          break;
      }
    }
    // Divide only once. Evaluating 3 / 5 / 3 * 5 sequentially would
    // produce 0.9999999999999999 and incorrectly disable an integer hit.
    return (numerator + addition * denominator) / denominator;
  });
}

export function resolveTowers(towers: readonly Tower[]): ResolvedTower[] {
  const side = influencePass(
    towers,
    towers.map((tower) => tower.base),
    sides,
  );
  const final = influencePass(towers, side, corners);
  return towers.map((tower, i) => ({
    ...tower,
    side: side[i]!,
    value: final[i]!,
  }));
}

/** Split the displayed value without rounding a survivor across a defeat boundary. */
export function numberParts(value: number): [string, string] {
  const sign = value < 0 ? '−' : '';
  const absolute = Math.abs(value);
  if (absolute >= 100000) {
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

// Integer hits on a rational HP can be represented exactly. Even repeated
// multiplication beyond Number.MAX_VALUE can subsequently converge by division.
export class Health {
  private numerator: bigint;
  private denominator = 1n;

  constructor(initial: number) {
    if (Number.isInteger(initial)) {
      this.numerator = BigInt(initial);
      return;
    }
    if (!Number.isFinite(initial))
      throw new RangeError('Enemy HP must be finite.');
    const [decimal, exponent = '0'] = Math.abs(initial).toString().split('e');
    const [whole, fraction = ''] = decimal!.split('.');
    const shift = Number(exponent) - fraction.length;
    this.numerator = BigInt(whole + fraction) * (initial < 0 ? -1n : 1n);
    if (shift > 0) this.numerator *= 10n ** BigInt(shift);
    else this.denominator = 10n ** BigInt(-shift);
  }

  hit(op: Operator, towerValue: number) {
    const n = BigInt(Math.trunc(towerValue));
    if (!n) return;
    switch (op) {
      case 'add':
        this.numerator += n * this.denominator;
        break;
      case 'subtract':
        this.numerator -= n * this.denominator;
        break;
      case 'multiply':
        this.numerator *= n;
        break;
      case 'divide':
        this.denominator *= n < 0n ? -n : n;
        if (n < 0n) this.numerator = -this.numerator;
        break;
    }
  }

  get negative() {
    return this.numerator < 0n;
  }

  defeated(kind: EnemyKind) {
    return (
      this.numerator < this.denominator &&
      (kind === 'normal' || this.numerator > -this.denominator)
    );
  }

  parts(): [string, string] {
    const sign = this.negative ? '−' : '';
    const absolute = this.negative ? -this.numerator : this.numerator;
    const whole = (absolute / this.denominator).toString();
    if (whole.length > 5)
      return [
        sign + whole[0],
        '.' + whole.slice(1, 3) + 'e' + (whole.length - 1),
      ];
    const hundredths = Number(
      ((absolute % this.denominator) * 100n) / this.denominator,
    );
    return [
      sign + whole,
      hundredths
        ? '.' + String(hundredths).padStart(2, '0').replace(/0$/, '')
        : '',
    ];
  }
}
