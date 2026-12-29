/**
 * ExactDecimal: Zero-floating-point exact rational arithmetic built strictly on native BigInt.
 *
 * Represents every value as a normalized reduced fraction (num / den) with den > 0n.
 * - Never calls JavaScript Number() or parseFloat().
 * - Preserves full rational precision through intermediate multiplications and divisions
 *   (e.g., (BT-129 * BT-146) / BT-149 without premature truncation).
 * - Applies signed ROUND_HALF_UP (half away from zero, supporting negative values) strictly
 *   once at the requested decimal scale (e.g., 0.01).
 */

function absBigInt(n: bigint): bigint {
  return n < 0n ? -n : n;
}

function gcdBigInt(a: bigint, b: bigint): bigint {
  let x = absBigInt(a);
  let y = absBigInt(b);
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

function pow10(exp: number): bigint {
  let result = 1n;
  for (let i = 0; i < exp; i++) {
    result *= 10n;
  }
  return result;
}

const DECIMAL_REGEX = /^([+-])?(?:(\d+)(?:\.(\d*))?|\.(\d+))$/;

export class ExactDecimal {
  public readonly num: bigint;
  public readonly den: bigint;

  constructor(num: bigint, den: bigint = 1n) {
    if (den === 0n) {
      throw new Error('Division by zero in ExactDecimal');
    }
    if (num === 0n) {
      this.num = 0n;
      this.den = 1n;
      return;
    }
    const sign = den < 0n ? -1n : 1n;
    const normNum = num * sign;
    const normDen = den * sign;
    const g = gcdBigInt(normNum, normDen);
    this.num = normNum / g;
    this.den = normDen / g;
  }

  public static readonly ZERO = new ExactDecimal(0n, 1n);
  public static readonly ONE = new ExactDecimal(1n, 1n);

  public static tryParse(raw: string | undefined | null): ExactDecimal | null {
    if (raw === undefined || raw === null) return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;

    const match = DECIMAL_REGEX.exec(trimmed);
    if (!match) return null;

    const signStr = match[1] ?? '+';
    const intPart = match[2] ?? '0';
    const fracPart = match[3] ?? match[4] ?? '';

    const combinedDigits = `${intPart}${fracPart}`;
    const magnitude = BigInt(combinedDigits);
    const signedNum = signStr === '-' ? -magnitude : magnitude;
    const den = pow10(fracPart.length);
    return new ExactDecimal(signedNum, den);
  }

  public static parse(raw: string): ExactDecimal {
    const parsed = ExactDecimal.tryParse(raw);
    if (!parsed) {
      throw new Error(`Invalid decimal value: "${raw}"`);
    }
    return parsed;
  }

  public add(other: ExactDecimal): ExactDecimal {
    return new ExactDecimal(this.num * other.den + other.num * this.den, this.den * other.den);
  }

  public sub(other: ExactDecimal): ExactDecimal {
    return new ExactDecimal(this.num * other.den - other.num * this.den, this.den * other.den);
  }

  public mul(other: ExactDecimal): ExactDecimal {
    return new ExactDecimal(this.num * other.num, this.den * other.den);
  }

  public div(other: ExactDecimal): ExactDecimal {
    if (other.num === 0n) {
      throw new Error('Division by zero in ExactDecimal.div');
    }
    return new ExactDecimal(this.num * other.den, this.den * other.num);
  }

  public neg(): ExactDecimal {
    return new ExactDecimal(-this.num, this.den);
  }

  public abs(): ExactDecimal {
    return new ExactDecimal(absBigInt(this.num), this.den);
  }

  public isZero(): boolean {
    return this.num === 0n;
  }

  public isNegative(): boolean {
    return this.num < 0n;
  }

  public eq(other: ExactDecimal): boolean {
    return this.num === other.num && this.den === other.den;
  }

  public compare(other: ExactDecimal): -1 | 0 | 1 {
    const lhs = this.num * other.den;
    const rhs = other.num * this.den;
    if (lhs < rhs) return -1;
    if (lhs > rhs) return 1;
    return 0;
  }

  /**
   * Signed ROUND_HALF_UP (half away from zero) to `scale` decimal places.
   * Examples at scale=2:
   *  -  59.985  ->  59.99
   *  - -59.985  -> -59.99
   *  -   0.005  ->   0.01
   *  -  -0.005  ->  -0.01
   */
  public roundHalfUp(scale: number = 2): ExactDecimal {
    const factor = pow10(scale);
    const isNeg = this.num < 0n;
    const absScaledNum = absBigInt(this.num) * factor;
    const quotient = absScaledNum / this.den;
    const remainder = absScaledNum % this.den;

    // Half away from zero: remainder / den >= 1/2  <=>  2 * remainder >= den
    const roundedMag = remainder * 2n >= this.den ? quotient + 1n : quotient;
    const signed = isNeg && roundedMag !== 0n ? -roundedMag : roundedMag;
    return new ExactDecimal(signed, factor);
  }

  /**
   * Formats this value rounded (ROUND_HALF_UP) to exactly `scale` decimal places.
   */
  public toFixed(scale: number = 2): string {
    const factor = pow10(scale);
    const isNeg = this.num < 0n;
    const absScaledNum = absBigInt(this.num) * factor;
    const quotient = absScaledNum / this.den;
    const remainder = absScaledNum % this.den;
    const roundedMag = remainder * 2n >= this.den ? quotient + 1n : quotient;

    if (scale === 0) {
      return `${isNeg && roundedMag !== 0n ? '-' : ''}${roundedMag.toString()}`;
    }

    const intPart = roundedMag / factor;
    const fracPart = roundedMag % factor;
    const fracStr = fracPart.toString().padStart(scale, '0');
    const signPrefix = isNeg && roundedMag !== 0n ? '-' : '';
    return `${signPrefix}${intPart.toString()}.${fracStr}`;
  }

  /**
   * Formats exact terminating decimal without rounding (up to `maxDecimals` for repeating rationals).
   */
  public toExactString(maxDecimals: number = 8): string {
    if (this.num === 0n) return '0';
    const isNeg = this.num < 0n;
    const absNum = absBigInt(this.num);
    const intPart = absNum / this.den;
    let rem = absNum % this.den;

    if (rem === 0n) {
      return `${isNeg ? '-' : ''}${intPart.toString()}`;
    }

    let frac = '';
    for (let i = 0; i < maxDecimals && rem !== 0n; i++) {
      rem *= 10n;
      const digit = rem / this.den;
      rem = rem % this.den;
      frac += digit.toString();
    }

    const suffix = rem !== 0n ? '…' : '';
    return `${isNeg ? '-' : ''}${intPart.toString()}.${frac}${suffix}`;
  }
}
