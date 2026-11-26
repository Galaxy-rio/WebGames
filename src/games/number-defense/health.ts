import type { EnemyKind, Operator } from './rules.ts';
import {
  absolute,
  applyArithmetic,
  fractionParts,
  fromNumber,
  type Fraction,
} from './numbers.ts';

export class Health {
  private value: Fraction;

  constructor(initial: number) {
    this.value = fromNumber(initial);
  }

  get negative() {
    return this.value.numerator < 0n;
  }

  meetsMinimum(minimum: Fraction) {
    if (minimum.numerator === 0n) return true;
    const magnitude = absolute(this.value);
    return (
      magnitude.numerator * minimum.denominator >=
      minimum.numerator * magnitude.denominator
    );
  }

  hit(op: Operator, value: number | Fraction | null) {
    if (op === 'modulus') this.value = absolute(this.value);
    else if (value !== null) {
      const operand = typeof value === 'number' ? fromNumber(value) : value;
      this.value = applyArithmetic(this.value, op, operand);
    }
  }

  defeated(kind: EnemyKind) {
    const { numerator, denominator } = this.value;
    return (
      numerator < denominator && (kind === 'normal' || numerator > -denominator)
    );
  }

  parts(): [string, string] {
    return fractionParts(this.value);
  }
}
