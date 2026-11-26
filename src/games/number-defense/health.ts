import type { EnemyKind, Operator } from './rules.ts';
import {
  absolute,
  applyArithmetic,
  complexComponentLabel,
  fraction,
  fractionParts,
  fromNumber,
  negate,
  numericValue,
  realRoot,
  zero,
  type Fraction,
} from './numbers.ts';

export type HealthSeed = number | { real: number; imaginary: number };

function square(value: Fraction): Fraction {
  return {
    numerator: value.numerator ** 2n,
    denominator: value.denominator ** 2n,
  };
}

export class Health {
  private real: Fraction;
  private imaginary: Fraction;
  private knownMagnitude?: Fraction;

  constructor(initial: HealthSeed) {
    this.real = fromNumber(
      typeof initial === 'number' ? initial : initial.real,
    );
    this.imaginary =
      typeof initial === 'number' ? zero : fromNumber(initial.imaginary);
  }

  static fromParts(real: Fraction, imaginary: Fraction, magnitude?: Fraction) {
    const health = new Health(0);
    health.real = real;
    health.imaginary = imaginary;
    health.knownMagnitude = magnitude;
    return health;
  }

  get complex() {
    return this.imaginary.numerator !== 0n;
  }
  get negative() {
    return !this.complex && this.real.numerator < 0n;
  }

  private magnitudeSquared() {
    return applyArithmetic(square(this.real), 'add', square(this.imaginary));
  }

  magnitude(): Fraction {
    if (!this.complex) return absolute(this.real);
    return (this.knownMagnitude ??= realRoot(
      this.magnitudeSquared(),
      fraction(2n),
    )!);
  }

  meetsMinimum(minimum: Fraction) {
    if (minimum.numerator === 0n) return true;
    if (this.complex && !this.knownMagnitude) {
      const squared = this.magnitudeSquared();
      return (
        squared.numerator * minimum.denominator ** 2n >=
        minimum.numerator ** 2n * squared.denominator
      );
    }
    const magnitude = this.magnitude();
    return (
      magnitude.numerator * minimum.denominator >=
      minimum.numerator * magnitude.denominator
    );
  }

  hit(op: Operator, value: number | Fraction | null): RootFamily | undefined {
    if (op === 'modulus') {
      this.real = this.magnitude();
      this.imaginary = zero;
      this.knownMagnitude = undefined;
      return;
    }
    if (value === null) return;
    const operand = typeof value === 'number' ? fromNumber(value) : value;
    if (op === 'root') {
      const degree = operand.numerator / operand.denominator;
      if (degree > 1n) return this.roots(degree);
      return;
    }
    this.real = applyArithmetic(this.real, op, operand);
    if (op === 'multiply' || op === 'divide') {
      this.imaginary = applyArithmetic(this.imaginary, op, operand);
      if (this.knownMagnitude)
        this.knownMagnitude = applyArithmetic(
          this.knownMagnitude,
          op,
          absolute(operand),
        );
    } else if (operand.numerator !== 0n) this.knownMagnitude = undefined;
  }

  roots(degree: bigint) {
    return new RootFamily(this.real, this.imaginary, this.magnitude(), degree);
  }

  defeated(kind: EnemyKind) {
    if (this.complex) return false;
    const { numerator, denominator } = this.real;
    return (
      numerator < denominator && (kind === 'normal' || numerator > -denominator)
    );
  }

  parts(): [string, string] {
    if (!this.complex) return fractionParts(this.real);
    const real =
      this.real.numerator === 0n ? '' : complexComponentLabel(this.real);
    const sign = this.imaginary.numerator < 0n ? '−' : real ? '+' : '';
    const imaginary = absolute(this.imaginary);
    const coefficient =
      imaginary.numerator === imaginary.denominator
        ? ''
        : complexComponentLabel(imaginary);
    return [real + sign + coefficient + 'i', ''];
  }
}

// Each index is one distinct branch (with multiplicity at zero). Large families
// keep co-located complex roots together until an attack picks out one member.
export class RootFamily {
  readonly degree: bigint;
  private radius: Fraction;
  private axis: number | undefined;
  private turn: number;
  private principal?: [Fraction, Fraction];

  constructor(
    real: Fraction,
    imaginary: Fraction,
    magnitude: Fraction,
    degree: bigint,
  ) {
    if (degree < 1n)
      throw new RangeError('A root needs a positive integer degree.');
    this.degree = degree;
    this.radius = realRoot(magnitude, fraction(degree))!;
    if (degree === 1n) this.principal = [real, imaginary];
    else if (degree === 2n && imaginary.numerator !== 0n) {
      // Compute the larger component first, then use 2uv = Im(z). This
      // preserves exact roots such as sqrt(3+4i) and avoids cancellation.
      const sum = applyArithmetic(magnitude, 'add', absolute(real));
      const larger = realRoot(
        fraction(sum.numerator, 2n * sum.denominator),
        fraction(2n),
      )!;
      const smaller = fraction(
        imaginary.numerator * larger.denominator,
        2n * imaginary.denominator * larger.numerator,
      );
      this.principal =
        real.numerator >= 0n
          ? [larger, smaller]
          : [
              absolute(smaller),
              imaginary.numerator < 0n ? negate(larger) : larger,
            ];
    }
    if (imaginary.numerator === 0n) this.axis = real.numerator < 0n ? 2 : 0;
    else if (real.numerator === 0n)
      this.axis = imaginary.numerator < 0n ? 3 : 1;
    if (this.axis !== undefined) this.turn = this.axis / 4;
    else {
      const ratio = fraction(
        imaginary.numerator * real.denominator,
        imaginary.denominator * real.numerator,
      );
      const angle =
        Math.atan(numericValue(ratio)) + (real.numerator < 0n ? Math.PI : 0);
      this.turn = angle / (2 * Math.PI);
      if (this.turn < 0) this.turn += 1;
    }
  }

  at(index: bigint): Health {
    if (index < 0n || index >= this.degree)
      throw new RangeError('Root index out of range.');
    if (this.radius.numerator === 0n) return new Health(0);
    if (this.principal) {
      const [u, v] = this.principal;
      return index === 0n
        ? Health.fromParts(u, v, this.radius)
        : Health.fromParts(negate(u), negate(v), this.radius);
    }
    if (this.axis !== undefined) {
      const quarter = 4n * index + BigInt(this.axis);
      if (quarter % this.degree === 0n) {
        switch (Number((quarter / this.degree) % 4n)) {
          case 0:
            return Health.fromParts(this.radius, zero);
          case 1:
            return Health.fromParts(zero, this.radius, this.radius);
          case 2:
            return Health.fromParts(negate(this.radius), zero);
          case 3:
            return Health.fromParts(zero, negate(this.radius), this.radius);
        }
      }
    }
    // Reduce against the nearest quadrant using integer indices first. Even
    // near an axis a non-real root must keep its imaginary component.
    const quarter = index * 4n;
    const sourceQuarter = fromNumber(this.turn * 4);
    const offset = fraction(
      (quarter % this.degree) * sourceQuarter.denominator +
        sourceQuarter.numerator,
      sourceQuarter.denominator * this.degree,
    );
    const angle = numericValue(offset) * (Math.PI / 2);
    const component = (factor: number) => {
      const f = fromNumber(Number(factor.toPrecision(15)));
      return fraction(
        this.radius.numerator * f.numerator,
        this.radius.denominator * f.denominator,
      );
    };
    const c = component(Math.cos(angle)),
      s = component(Math.sin(angle));
    switch (Number((quarter / this.degree) % 4n)) {
      case 1:
        return Health.fromParts(negate(s), c, this.radius);
      case 2:
        return Health.fromParts(negate(c), negate(s), this.radius);
      case 3:
        return Health.fromParts(s, negate(c), this.radius);
      default:
        return Health.fromParts(c, s, this.radius);
    }
  }

  *ranges(): Generator<{ start: bigint; end: bigint }> {
    if (this.degree <= 8n) {
      for (let i = 0n; i < this.degree; i++) yield { start: i, end: i + 1n };
      return;
    }
    const realIndices: bigint[] = [];
    if (this.axis === 0) {
      realIndices.push(0n);
      if (this.degree % 2n === 0n) realIndices.push(this.degree / 2n);
    } else if (this.axis === 2 && this.degree % 2n === 1n)
      realIndices.push((this.degree - 1n) / 2n);
    let start = 0n;
    for (const i of realIndices) {
      if (start < i) yield { start, end: i };
      yield { start: i, end: i + 1n };
      start = i + 1n;
    }
    if (start < this.degree) yield { start, end: this.degree };
  }
}
