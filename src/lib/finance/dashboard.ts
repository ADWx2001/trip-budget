import { D, sum, ZERO, type Money } from "./money";

/**
 * Dashboard helpers (pure). They only re-slice amounts the Ledger already computed
 * (effective, post-refund, confirmed-only), so dashboard figures can never drift from
 * the settlement or the reports.
 */

export interface CategoryTotal {
  categoryId: string;
  name: string;
  total: Money;
}

export function categoryTotals(
  categories: { id: string; name: string }[],
  expenses: { id: string; categoryId: string; status: "CONFIRMED" | "REVERSED" }[],
  effective: Map<string, Money>,
): CategoryTotal[] {
  return categories
    .map((c) => ({
      categoryId: c.id,
      name: c.name,
      total: sum(expenses.filter((e) => e.categoryId === c.id && e.status === "CONFIRMED").map((e) => effective.get(e.id) ?? ZERO)),
    }))
    .filter((c) => c.total.greaterThan(0))
    .sort((a, b) => b.total.comparedTo(a.total) || a.name.localeCompare(b.name));
}

/** Percentage 0..100 (one decimal) of part/whole, clamped; 0 when whole is not positive. For progress bars only. */
export function percent(part: Money, whole: Money): number {
  if (whole.lessThanOrEqualTo(0) || part.lessThanOrEqualTo(0)) return 0;
  const p = part.div(whole).mul(100);
  return Number((p.greaterThan(100) ? D(100) : p).toDecimalPlaces(1).toString());
}
