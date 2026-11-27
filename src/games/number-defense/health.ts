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
  shield: Fraction | null;

  constructor(initial: number, threshold?: number) {
    this.value = fromNumber(initial);
    this.shield =
      threshold !== undefined && initial <= threshold
        ? fromNumber(threshold)
        : null;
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

  hit(
    op: Operator,
    value: number | Fraction | null,
  ): 'hit' | 'blocked' | 'broken' {
    let next = this.value;
    if (op === 'modulus') next = absolute(this.value);
    else if (value !== null) {
      const operand = typeof value === 'number' ? fromNumber(value) : value;
      next = applyArithmetic(this.value, op, operand);
    }
    if (
      this.shield &&
      next.numerator * this.value.denominator <
        this.value.numerator * next.denominator
    )
      return 'blocked';
    this.value = next;
    if (
      this.shield &&
      next.numerator * this.shield.denominator >
        this.shield.numerator * next.denominator
    ) {
      this.shield = null;
      return 'broken';
    }
    return 'hit';
  }

  defeated(kind: EnemyKind) {
    if (this.shield) return false;
    const { numerator, denominator } = this.value;
    return (
      numerator < denominator && (kind === 'normal' || numerator > -denominator)
    );
  }

  parts(): [string, string] {
    return fractionParts(this.value);
  }
}
