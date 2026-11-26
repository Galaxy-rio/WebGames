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

export function negate(value: Fraction): Fraction {
  return { numerator: -value.numerator, denominator: value.denominator };
}

function exactIntegerRoot(value: bigint, degree: bigint): bigint | undefined {
  if (value <= 1n || degree === 1n) return value;
  const bits = BigInt(value.toString(2).length);
  if (degree >= bits) return undefined;
  let root = 1n << ((bits + degree - 1n) / degree);
  for (;;) {
    const next =
      ((degree - 1n) * root + value / root ** (degree - 1n)) / degree;
    if (next >= root) break;
    root = next;
  }
  return root ** degree === value ? root : undefined;
}

// A tower keeps one real result. Its fractional degree is used in full here.
export function realRoot(
  value: Fraction,
  index: Fraction,
): Fraction | undefined {
  if (index.numerator === 0n) return undefined;
  const inverse = fraction(index.denominator, index.numerator);
  if (value.numerator === 0n) return inverse.numerator > 0n ? zero : undefined;
  if (value.numerator < 0n && inverse.denominator % 2n === 0n) return undefined;
  const negative = value.numerator < 0n && inverse.numerator % 2n !== 0n;
  const magnitude = absolute(value);
  if (magnitude.numerator === magnitude.denominator)
    return fraction(negative ? -1n : 1n);
  const power = absolute(inverse).numerator;
  const nr = exactIntegerRoot(magnitude.numerator, inverse.denominator);
  const dr = exactIntegerRoot(magnitude.denominator, inverse.denominator);
  // Materialize exact integer powers when they fit. The logarithmic path also
  // handles irrational roots and large inputs without an intermediate Infinity.
  if (
    nr !== undefined &&
    dr !== undefined &&
    (power === 1n ||
      power * BigInt(Math.max(nr.toString(2).length, dr.toString(2).length)) <=
        16384n)
  ) {
    const a = nr ** power,
      b = dr ** power;
    const result = inverse.numerator > 0n ? fraction(a, b) : fraction(b, a);
    return negative ? negate(result) : result;
  }
  const { mantissa, exponent } = scaledRatio(magnitude);
  const log = (Math.log10(mantissa) + exponent) * numericValue(inverse);
  if (!Number.isFinite(log)) return undefined;
  const scale = Math.floor(log);
  const coefficient = fromNumber(Number((10 ** (log - scale)).toPrecision(15)));
  try {
    const place = 10n ** BigInt(Math.abs(scale));
    const result =
      scale >= 0
        ? fraction(coefficient.numerator * place, coefficient.denominator)
        : fraction(coefficient.numerator, coefficient.denominator * place);
    return negative ? negate(result) : result;
  } catch (error) {
    if (error instanceof RangeError) return undefined;
    throw error;
  }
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

export function complexComponentLabel(value: Fraction): string {
  const [whole, digits] = fractionParts(value);
  if (value.numerator === 0n || digits || (whole !== '0' && whole !== '−0'))
    return whole + digits;
  const { mantissa, exponent } = scaledRatio(value);
  const [coefficient, shift] = mantissa.toExponential(2).split('e');
  return `${value.numerator < 0n ? '−' : ''}${Number(coefficient)}e${exponent + Number(shift)}`;
}
