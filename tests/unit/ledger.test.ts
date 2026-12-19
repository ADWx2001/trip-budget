import { describe, expect, it } from "vitest";
import { computeLedger, type LedgerInput } from "@/lib/finance/ledger";
import { allocateEqually, D, fromMinor, toMinor } from "@/lib/finance/money";
import { formatMoney } from "@/lib/finance/format";

const joined = (n: number) => new Date(2026, 0, n);
const person = (id: string, day = 1, isActive = true) => ({ id, fullName: id, isActive, joinedAt: joined(day) });
const pay = (id: string, participantId: string, amount: string, status: "CONFIRMED" | "REVERSED" = "CONFIRMED") => ({
  id, participantId, amount: D(amount), status,
});
const exp = (
  id: string, amount: string, source: "GROUP_FUND" | "PERSONAL", paidById: string | null = null,
  status: "CONFIRMED" | "REVERSED" = "CONFIRMED",
) => ({ id, amount: D(amount), paymentSource: source, paidById, status });

function base(over: Partial<LedgerInput> = {}): LedgerInput {
  return {
    contributionPerPerson: D(10000),
    estimatedBudget: D(100000),
    participants: [person("A", 1), person("K", 2), person("N", 3), person("T", 4)],
    contributions: [],
    expenses: [],
    adjustments: [],
    ...over,
  };
}
const net = (l: ReturnType<typeof computeLedger>, id: string) => l.participants.find((p) => p.id === id)!.netBalance.toString();

describe("money helpers", () => {
  it("allocates remainder minor units deterministically to the first shares", () => {
    const shares = allocateEqually(10000n, 3); // 100.00 / 3
    expect(shares).toEqual([3334n, 3333n, 3333n]);
    expect(shares.reduce((a, b) => a + b, 0n)).toBe(10000n);
  });
  it("round-trips minor units and rejects sub-cent amounts", () => {
    expect(fromMinor(toMinor(D("12.34"))).toString()).toBe("12.34");
    expect(() => toMinor(D("0.001"))).toThrow();
  });
  it("formats money without floating point", () => {
    expect(formatMoney(D("1234567.8"), "LKR")).toBe("LKR 1,234,567.80");
    expect(formatMoney(D("-50"), "LKR")).toBe("LKR -50.00".replace("LKR -", "-LKR "));
  });
  it("avoids float error: 0.1 + 0.2 is exactly 0.3", () => {
    expect(D("0.1").plus(D("0.2")).toString()).toBe("0.3");
  });
});

describe("equal contribution, partial payments, outstanding", () => {
  it("expects participants x contribution", () => {
    expect(computeLedger(base()).expectedCollection.toString()).toBe("40000");
  });
  it("tracks multiple partial payments and outstanding per person", () => {
    const l = computeLedger(base({ contributions: [pay("1", "A", "4000"), pay("2", "A", "3000"), pay("3", "K", "10000")] }));
    const a = l.participants.find((p) => p.id === "A")!;
    expect(a.paid.toString()).toBe("7000");
    expect(a.outstanding.toString()).toBe("3000");
    expect(l.totalCollected.toString()).toBe("17000");
    expect(l.totalOutstanding.toString()).toBe("23000"); // 3000 + 0 + 10000 + 10000
  });
  it("keeps overpayment as a credit and never discards it", () => {
    const l = computeLedger(base({ contributions: [pay("1", "A", "12000")] }));
    const a = l.participants.find((p) => p.id === "A")!;
    expect(a.overpaid.toString()).toBe("2000");
    expect(a.outstanding.toString()).toBe("0");
    expect(l.totalCollected.toString()).toBe("12000");
    expect(l.groupCash.toString()).toBe("12000");
  });
  it("excludes reversed payments from every total", () => {
    const l = computeLedger(base({ contributions: [pay("1", "A", "10000"), pay("2", "A", "5000", "REVERSED")] }));
    expect(l.totalCollected.toString()).toBe("10000");
  });
});

describe("expenses and group cash", () => {
  it("group-fund expenses reduce cash; personal expenses do not", () => {
    const l = computeLedger(
      base({
        contributions: [pay("1", "A", "10000"), pay("2", "K", "10000")],
        expenses: [exp("e1", "6000", "GROUP_FUND"), exp("e2", "4000", "PERSONAL", "A")],
      }),
    );
    expect(l.groupFundedExpenses.toString()).toBe("6000");
    expect(l.personalExpenses.toString()).toBe("4000");
    expect(l.totalExpenses.toString()).toBe("10000");
    expect(l.groupCash.toString()).toBe("14000");
    expect(l.budgetRemaining.toString()).toBe("90000");
  });
  it("never counts a reversed expense", () => {
    const l = computeLedger(base({ expenses: [exp("e1", "6000", "GROUP_FUND", null, "REVERSED")] }));
    expect(l.totalExpenses.toString()).toBe("0");
  });
  it("a refund reverses the expense's financial effect (group fund: cash comes back)", () => {
    const input = base({
      contributions: [pay("1", "A", "10000")],
      expenses: [exp("e1", "6000", "GROUP_FUND")],
      adjustments: [{ expenseId: "e1", type: "REFUND", amount: D("1500") }],
    });
    const l = computeLedger(input);
    expect(l.totalExpenses.toString()).toBe("4500");
    expect(l.groupCash.toString()).toBe("5500");
  });
  it("a refund on a personal expense lowers the payer's credit", () => {
    const l = computeLedger(
      base({
        expenses: [exp("e1", "8000", "PERSONAL", "N")],
        adjustments: [{ expenseId: "e1", type: "REFUND", amount: D("3000") }],
      }),
    );
    expect(l.participants.find((p) => p.id === "N")!.personalPaid.toString()).toBe("5000");
  });
});

describe("spec settlement example", () => {
  const input = base({
    contributions: [pay("1", "A", "10000"), pay("2", "K", "10000"), pay("3", "N", "10000"), pay("4", "T", "10000")],
    expenses: [exp("e1", "15000", "PERSONAL", "A"), exp("e2", "5000", "PERSONAL", "N"), exp("e3", "20000", "GROUP_FUND")],
  });
  it("matches the documented balances and group cash", () => {
    const l = computeLedger(input);
    expect(l.totalExpenses.toString()).toBe("40000");
    expect(net(l, "A")).toBe("15000");
    expect(net(l, "K")).toBe("0");
    expect(net(l, "N")).toBe("5000");
    expect(net(l, "T")).toBe("0");
    expect(l.groupCash.toString()).toBe("20000");
    expect(l.reconciliation.ok).toBe(true);
  });
});

describe("rounding and reconciliation", () => {
  it("splits an indivisible total exactly and keeps shares summing to the total", () => {
    const l = computeLedger(
      base({ participants: [person("A", 1), person("B", 2), person("C", 3)], expenses: [exp("e1", "100", "GROUP_FUND")], contributions: [pay("1", "A", "100")] }),
    );
    expect(l.participants.map((p) => p.expenseShare.toString())).toEqual(["33.34", "33.33", "33.33"]);
    expect(l.participants.reduce((s, p) => s.plus(p.expenseShare), D(0)).toString()).toBe("100");
    expect(l.reconciliation.ok).toBe(true);
  });
  it("is order independent: input order does not change who gets the extra cent", () => {
    const a = computeLedger(base({ participants: [person("C", 3), person("A", 1), person("B", 2)], expenses: [exp("e", "100", "GROUP_FUND")] }));
    expect(a.participants.map((p) => p.id)).toEqual(["A", "B", "C"]);
  });
  it("reconciles across a mix of partial pay, overpay, refund, reversal and personal spend", () => {
    const l = computeLedger(
      base({
        contributions: [pay("1", "A", "7000"), pay("2", "K", "13000"), pay("3", "N", "10000"), pay("4", "T", "1000", "REVERSED")],
        expenses: [exp("e1", "9999.99", "GROUP_FUND"), exp("e2", "3333.33", "PERSONAL", "T"), exp("e3", "500", "PERSONAL", "A", "REVERSED")],
        adjustments: [{ expenseId: "e1", type: "REFUND", amount: D("0.99") }],
      }),
    );
    expect(l.reconciliation.ok).toBe(true);
    expect(l.reconciliation.difference.toString()).toBe("0");
  });
  it("detects a reconciliation failure when an inactive participant holds money", () => {
    const l = computeLedger(base({ participants: [person("A"), person("B", 2, false)], contributions: [pay("1", "B", "5000")] }));
    expect(l.reconciliation.ok).toBe(false);
    expect(l.reconciliation.difference.toString()).toBe("-5000");
  });
  it("handles a trip with no participants without dividing by zero", () => {
    const l = computeLedger(base({ participants: [] }));
    expect(l.participantCount).toBe(0);
    expect(l.expectedCollection.toString()).toBe("0");
  });
});
