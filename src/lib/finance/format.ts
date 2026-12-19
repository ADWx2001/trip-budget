import type { Money } from "./money";

/** "LKR 10,000.00". Built from the exact decimal string; no floating point involved. */
export function formatMoney(amount: Money, currency: string): string {
  const [whole, frac = "00"] = amount.abs().toFixed(2).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${amount.isNegative() ? "-" : ""}${currency} ${grouped}.${frac}`;
}

/** Wall-clock values are stored as UTC and shown as UTC, so every viewer sees what was entered. */
export function formatDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}
export function formatDateTime(d: Date): string {
  return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)}`;
}
export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Plain 2-decimal string for form inputs and CSV. */
export function plainAmount(amount: Money): string {
  return amount.toFixed(2);
}
