import { Prisma } from "@/generated/prisma/client";

/**
 * Exact money arithmetic. All amounts are Prisma.Decimal (decimal.js); JavaScript
 * `number` is never used for financial totals. Allocation uses integer minor units
 * (bigint, 1 unit = 0.01) so shares always sum exactly to the total.
 */
export type Money = Prisma.Decimal;

export const D = (value: string | number | Money): Money => new Prisma.Decimal(value);
export const ZERO: Money = D(0);

export function sum(values: Iterable<Money>): Money {
  let total = ZERO;
  for (const v of values) total = total.plus(v);
  return total;
}

export function max0(value: Money): Money {
  return value.isNegative() ? ZERO : value;
}

/** Converts a 2-decimal amount to integer minor units. Throws if it has sub-cent precision. */
export function toMinor(amount: Money): bigint {
  const scaled = amount.mul(100);
  if (!scaled.isInteger()) throw new Error(`Amount ${amount.toString()} has more than 2 decimal places`);
  return BigInt(scaled.toFixed(0));
}

export function fromMinor(minor: bigint): Money {
  return D(minor.toString()).div(100);
}

/**
 * Splits `totalMinor` into `parts` equal shares.
 * Rounding method: every share gets floor(total / parts); the remaining
 * (total mod parts) minor units are handed out one each to the FIRST shares in the
 * order the caller supplies. Callers sort deterministically (joinedAt, then id), so the
 * same data always yields the same split and the shares sum exactly to the total.
 */
export function allocateEqually(totalMinor: bigint, parts: number): bigint[] {
  if (!Number.isInteger(parts) || parts <= 0) throw new Error("parts must be a positive integer");
  const n = BigInt(parts);
  const negative = totalMinor < 0n;
  const abs = negative ? -totalMinor : totalMinor;
  const base = abs / n;
  const remainder = Number(abs % n);
  return Array.from({ length: parts }, (_, i) => {
    const share = base + (i < remainder ? 1n : 0n);
    return negative ? -share : share;
  });
}
