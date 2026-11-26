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
  /** Exact second-pass result used for hits, including repeating fractions. */
  operand: Fraction;
  /** Minimum absolute HP a target needs. A null minimum means the tower is idle. */
  targetMinimum: Fraction | null;
}

interface Fraction {
  readonly numerator: bigint;
  readonly denominator: bigint;
}

const zero: Fraction = { numerator: 0n, denominator: 1n };

function fraction(numerator: bigint, denominator = 1n): Fraction {
  if (denominator === 0n)
    throw new RangeError('A fraction needs a nonzero denominator.');
  if (!numerator) return zero;
  if (denominator < 0n) {
    numerator = -numerator;
    denominator = -denominator;
  }
  let a = numerator < 0n ? -numerator : numerator;
  let b = denominator;
  while (b !== 0n) [a, b] = [b, a % b];
  return { numerator: numerator / a, denominator: denominator / a };
}

function fromNumber(value: number): Fraction {
  if (Number.isSafeInteger(value)) return fraction(BigInt(value));
  if (!Number.isFinite(value))
    throw new RangeError('Game values must be finite.');
  const [decimal, exponent = '0'] = Math.abs(value).toString().split('e');
  const [whole, digits = ''] = decimal!.split('.');
  const shift = Number(exponent) - digits.length;
  const numerator = BigInt(whole + digits) * (value < 0 ? -1n : 1n);
  return shift > 0
    ? fraction(numerator * 10n ** BigInt(shift))
    : fraction(numerator, 10n ** BigInt(-shift));
}

function numericValue(value: Fraction) {
  return Number(value.numerator) / Number(value.denominator);
}

export function promotesToElite(op: Operator, value: number | Fraction) {
  return (
    (op === 'multiply' || op === 'divide') &&
    (typeof value === 'number' ? value < 0 : value.numerator < 0n)
  );
}

export function targetMinimum(
  op: Operator,
  value: number | Fraction,
): Fraction | null {
  if (op === 'add' || op === 'subtract') return zero;
  const { numerator, denominator } =
    typeof value === 'number' ? fromNumber(value) : value;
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

// Tower influence and enemy hits use the same arithmetic. A zero-valued
// source cannot act, including when the operator is multiplication or division.
function applyOperator(
  target: Fraction,
  op: Operator,
  source: Fraction,
): Fraction {
  const { numerator: a, denominator: b } = target;
  const { numerator: c, denominator: d } = source;
  if (c === 0n) return target;
  switch (op) {
    case 'add':
      return fraction(a * d + b * c, b * d);
    case 'subtract':
      return fraction(a * d - b * c, b * d);
    case 'multiply':
      return fraction(a * c, b * d);
    case 'divide':
      return fraction(a * d, b * c);
  }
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
  input: readonly Fraction[],
  offsets: typeof sides | typeof corners,
) {
  const byCell = new Map(towers.map((tower, i) => [cellKey(tower), i]));
  return towers.map((tower, i) => {
    let scaled = input[i]!;
    let addition = zero;
    for (const [dx, dy] of offsets) {
      const cell = { x: tower.x + dx, y: tower.y + dy };
      if (!inBounds(cell)) continue;
      const index = byCell.get(cellKey(cell));
      if (index === undefined) continue;
      const op = towers[index]!.op;
      const source = input[index]!;
      if (op === 'add' || op === 'subtract')
        addition = applyOperator(addition, op, source);
      else scaled = applyOperator(scaled, op, source);
    }
    return applyOperator(scaled, 'add', addition);
  });
}

export function resolveTowers(towers: readonly Tower[]): ResolvedTower[] {
  const side = influencePass(
    towers,
    towers.map((tower) => fromNumber(tower.base)),
    sides,
  );
  const final = influencePass(towers, side, corners);
  return towers.map((tower, i) => ({
    ...tower,
    side: numericValue(side[i]!),
    value: numericValue(final[i]!),
    operand: final[i]!,
    targetMinimum: targetMinimum(tower.op, final[i]!),
  }));
}

/** Split a tower label into its large integer and smaller fractional text. */
export function numberParts(value: number): [string, string] {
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

// Use exact HP for the open defeat boundaries, independently of its display.
export class Health {
  private amount: Fraction;

  constructor(initial: number) {
    this.amount = fromNumber(initial);
  }

  hit(op: Operator, towerValue: number | Fraction) {
    const source =
      typeof towerValue === 'number' ? fromNumber(towerValue) : towerValue;
    this.amount = applyOperator(this.amount, op, source);
  }

  get negative() {
    return this.amount.numerator < 0n;
  }

  meetsMinimum(minimum: Fraction) {
    if (minimum.numerator === 0n) return true;
    const { numerator, denominator } = this.amount;
    const magnitude = numerator < 0n ? -numerator : numerator;
    return magnitude * minimum.denominator >= minimum.numerator * denominator;
  }

  defeated(kind: EnemyKind) {
    const { numerator, denominator } = this.amount;
    return (
      numerator < denominator && (kind === 'normal' || numerator > -denominator)
    );
  }

  parts(): [string, string] {
    const sign = this.negative ? '−' : '';
    const { numerator, denominator } = this.amount;
    const absolute = this.negative ? -numerator : numerator;
    const whole = (absolute / denominator).toString();
    if (whole.length > 5)
      return [
        sign + whole[0],
        '.' + whole.slice(1, 3) + 'e' + (whole.length - 1),
      ];
    const hundredths = Number(((absolute % denominator) * 100n) / denominator);
    return [
      sign + whole,
      hundredths
        ? '.' + String(hundredths).padStart(2, '0').replace(/0$/, '')
        : '',
    ];
  }
}
