export interface Fraction {
  readonly numerator: bigint;
  readonly denominator: bigint;
}

export const zero: Fraction = { numerator: 0n, denominator: 1n };

export function fraction(numerator: bigint, denominator = 1n): Fraction {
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

export function fromNumber(value: number): Fraction {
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

function scaledRatio(value: Fraction) {
  const n = (
    value.numerator < 0n ? -value.numerator : value.numerator
  ).toString();
  const d = value.denominator.toString();
  const lead = (s: string) =>
    Number(s.slice(0, 15)) / 10 ** (Math.min(15, s.length) - 1);
  return { mantissa: lead(n) / lead(d), exponent: n.length - d.length };
}

export function numericValue(value: Fraction) {
  const n = Number(value.numerator),
    d = Number(value.denominator);
  if (Number.isFinite(n) && Number.isFinite(d)) return n / d;
  const { mantissa, exponent } = scaledRatio(value);
  return (value.numerator < 0n ? -1 : 1) * Number(mantissa + 'e' + exponent);
}

export function applyArithmetic(
  target: Fraction,
  op: 'add' | 'subtract' | 'multiply' | 'divide',
  source: Fraction,
): Fraction {
  const { numerator: a, denominator: b } = target;
  const { numerator: c, denominator: d } = source;
  // A zero-valued source skips its turn. A zero target can still receive a neighbor's value.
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

export function absolute(value: Fraction): Fraction {
  return value.numerator < 0n
    ? { numerator: -value.numerator, denominator: value.denominator }
    : value;
}

export function fractionParts(value: Fraction): [string, string] {
  const sign = value.numerator < 0n ? '−' : '';
  const { numerator, denominator } = absolute(value);
  const whole = (numerator / denominator).toString();
  if (whole.length > 5)
    return [
      sign + whole[0],
      '.' + whole.slice(1, 3) + 'e' + (whole.length - 1),
    ];
  const hundredths = Number(((numerator % denominator) * 100n) / denominator);
  return [
    sign + whole,
    hundredths
      ? '.' + String(hundredths).padStart(2, '0').replace(/0$/, '')
      : '',
  ];
}
