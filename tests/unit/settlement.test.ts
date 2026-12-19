import { describe, expect, it } from "vitest";
import { computeLedger, type LedgerInput } from "@/lib/finance/ledger";
import { buildSettlementPlan, computeProgress, previewFingerprint, suggestTransfers, type Transfer } from "@/lib/finance/settlement";
import { categoryTotals, percent } from "@/lib/finance/dashboard";
import { D, ZERO } from "@/lib/finance/money";

const person = (id: string, day = 1) => ({ id, fullName: id, isActive: true, joinedAt: new Date(2026, 0, day) });
const pay = (id: string, participantId: string, amount: string) => ({ id, participantId, amount: D(amount), status: "CONFIRMED" as const });
const exp = (id: string, amount: string, source: "GROUP_FUND" | "PERSONAL", paidById: string | null = null) => ({
  id, amount: D(amount), paymentSource: source, paidById, status: "CONFIRMED" as const,
});
const input = (over: Partial<LedgerInput>): LedgerInput => ({
  contributionPerPerson: D(10000), estimatedBudget: D(0), participants: [], contributions: [], expenses: [], adjustments: [], ...over,
});
const fmt = (t: Transfer) => `${t.from ?? "POT"}>${t.to ?? "POT"}:${t.amount.toString()}`;

describe("settlement plan: spec example", () => {
  const plan = buildSettlementPlan(
    computeLedger(input({
      participants: [person("Asanka", 1), person("Kasun", 2), person("Nimal", 3), person("Tharindu", 4)],
      contributions: ["Asanka", "Kasun", "Nimal", "Tharindu"].map((n, i) => pay(`c${i}`, n, "10000")),
      expenses: [exp("e1", "15000", "PERSONAL", "Asanka"), exp("e2", "5000", "PERSONAL", "Nimal"), exp("e3", "20000", "GROUP_FUND")],
    })),
  );
  it("pays Asanka 15,000 and Nimal 5,000 out of the 20,000 group cash", () => {
    expect(plan.reconciled).toBe(true);
    expect(plan.groupCash.toString()).toBe("20000");
    expect(plan.owedToParticipants.toString()).toBe("20000");
    expect(plan.owedByParticipants.toString()).toBe("0");
    expect(plan.unallocatedCash.toString()).toBe("0");
    expect(plan.transfers.map(fmt)).toEqual(["POT>Asanka:15000", "POT>Nimal:5000"]);
  });
});

describe("transfer suggestions", () => {
  it("matches debtors to creditors directly, then uses the pot for the rest", () => {
    // net: A +900, B +300, C -500, D -100  (sum +600 = group cash)
    const t = suggestTransfers([
      { id: "A", net: D(900) }, { id: "B", net: D(300) }, { id: "C", net: D(-500) }, { id: "D", net: D(-100) },
    ]);
    expect(t.map(fmt)).toEqual(["C>A:500", "D>A:100", "POT>A:300", "POT>B:300"]);
  });
  it("sends the shortfall into the pot when group cash is negative", () => {
    // Expenses from the pot exceeded collections: C owes more than anyone is owed.
    const t = suggestTransfers([{ id: "A", net: D(100) }, { id: "C", net: D(-400) }]);
    expect(t.map(fmt)).toEqual(["C>A:100", "C>POT:300"]);
  });
  it("is deterministic regardless of input order, and empty when everyone is square", () => {
    const a = suggestTransfers([{ id: "X", net: D(50) }, { id: "Y", net: D(-50) }, { id: "Z", net: D(0) }]);
    const b = suggestTransfers([{ id: "Z", net: D(0) }, { id: "Y", net: D(-50) }, { id: "X", net: D(50) }]);
    expect(a.map(fmt)).toEqual(b.map(fmt));
    expect(suggestTransfers([{ id: "Z", net: ZERO }])).toEqual([]);
  });
});

describe("insufficient cash, overpayment, rounding", () => {
  it("flags a cash shortfall and still reconciles", () => {
    const plan = buildSettlementPlan(
      computeLedger(input({
        participants: [person("A"), person("B")],
        contributions: [pay("1", "A", "10000")],
        expenses: [exp("e", "15000", "GROUP_FUND")],
      })),
    );
    expect(plan.cashShortfall).toBe(true);
    expect(plan.groupCash.toString()).toBe("-5000");
    expect(plan.reconciled).toBe(true);
    // A paid 10000, owes 7500 -> +2500. B paid 0, owes 7500 -> -7500. 2500 direct, 5000 into the pot.
    expect(plan.transfers.map(fmt)).toEqual(["B>A:2500", "B>POT:5000"]);
  });
  it("treats an overpayment as a credit to be paid back", () => {
    const plan = buildSettlementPlan(
      computeLedger(input({ participants: [person("A"), person("B")], contributions: [pay("1", "A", "12000"), pay("2", "B", "10000")] })),
    );
    expect(plan.transfers.map(fmt)).toEqual(["POT>A:12000", "POT>B:10000"]);
  });
  it("splits an indivisible total without losing a cent", () => {
    const plan = buildSettlementPlan(
      computeLedger(input({
        participants: [person("A", 1), person("B", 2), person("C", 3)],
        contributions: [pay("1", "A", "10000"), pay("2", "B", "10000"), pay("3", "C", "10000")],
        expenses: [exp("e", "100.00", "GROUP_FUND")],
      })),
    );
    expect(plan.balances.map((b) => b.expenseShare.toString())).toEqual(["33.34", "33.33", "33.33"]);
    expect(plan.balances.reduce((s, b) => s.plus(b.expenseShare), ZERO).toString()).toBe("100");
    expect(plan.reconciled).toBe(true);
  });
  it("is NOT reconciled when an inactive participant holds money (blocks finalization)", () => {
    const l = computeLedger(input({
      participants: [person("A"), { ...person("B", 2), isActive: false }],
      contributions: [pay("1", "B", "5000")],
    }));
    const plan = buildSettlementPlan(l);
    expect(plan.reconciled).toBe(false);
    expect(plan.unallocatedCash.toString()).toBe("5000"); // cash that exists but belongs to nobody on the roster
  });
});

describe("property: transfers always reproduce the balances (randomized)", () => {
  // Small deterministic LCG so failures are reproducible.
  let seed = 20260101;
  const rnd = (n: number) => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed % n; };

  it("holds for 300 random trips", () => {
    for (let run = 0; run < 300; run++) {
      const n = 1 + rnd(7);
      const ids = Array.from({ length: n }, (_, i) => `P${i}`);
      const contributions = ids.flatMap((id, i) => (rnd(4) === 0 ? [] : [pay(`c${run}-${i}`, id, `${rnd(30000)}.${String(rnd(100)).padStart(2, "0")}`.replace(/^0+(?=\d)/, "") || "0")])).filter((c) => c.amount.greaterThan(0));
      const expenses = Array.from({ length: rnd(6) }, (_, i) =>
        rnd(2) ? exp(`e${i}`, `${1 + rnd(20000)}.${String(rnd(100)).padStart(2, "0")}`, "PERSONAL", ids[rnd(n)])
               : exp(`e${i}`, `${1 + rnd(20000)}.${String(rnd(100)).padStart(2, "0")}`, "GROUP_FUND"));
      const plan = buildSettlementPlan(computeLedger(input({ participants: ids.map((id, i) => person(id, i + 1)), contributions, expenses })));

      expect(plan.reconciled).toBe(true);
      for (const b of plan.balances) {
        const received = plan.transfers.filter((t) => t.to === b.participantId).reduce((s, t) => s.plus(t.amount), ZERO);
        const paid = plan.transfers.filter((t) => t.from === b.participantId).reduce((s, t) => s.plus(t.amount), ZERO);
        expect(received.minus(paid).toString()).toBe(b.netBalance.toString());
      }
      const potOut = plan.transfers.filter((t) => t.from === null).reduce((s, t) => s.plus(t.amount), ZERO);
      const potIn = plan.transfers.filter((t) => t.to === null).reduce((s, t) => s.plus(t.amount), ZERO);
      expect(potOut.minus(potIn).toString()).toBe(plan.groupCash.toString());
      expect(plan.transfers.every((t) => t.amount.greaterThan(0))).toBe(true);
    }
  });
});

describe("progress tracking", () => {
  const snapshot = [
    { participantId: "A", netBalance: D(900) }, { participantId: "B", netBalance: D(300) },
    { participantId: "C", netBalance: D(-500) }, { participantId: "D", netBalance: D(-100) },
  ];
  it("starts at zero and counts a direct transfer on both sides", () => {
    expect(computeProgress(snapshot, D(600), []).percentComplete).toBe(0);
    const p = computeProgress(snapshot, D(600), [{ senderId: "C", receiverId: "A", amount: D(500) }]);
    expect(p.participants.find((x) => x.participantId === "C")!.settled).toBe(true);
    expect(p.participants.find((x) => x.participantId === "A")!.remaining.toString()).toBe("400");
    expect(p.cashRemaining.toString()).toBe("600"); // pot untouched
  });
  it("reaches 100% and zero cash when every transfer is paid", () => {
    const p = computeProgress(snapshot, D(600), [
      { senderId: "C", receiverId: "A", amount: D(500) }, { senderId: "D", receiverId: "A", amount: D(100) },
      { senderId: null, receiverId: "A", amount: D(300) }, { senderId: null, receiverId: "B", amount: D(300) },
    ]);
    expect(p.allSettled).toBe(true);
    expect(p.percentComplete).toBe(100);
    expect(p.cashRemaining.toString()).toBe("0");
  });
});

describe("preview fingerprint and dashboard helpers", () => {
  it("changes when any balance changes", () => {
    const base = input({ participants: [person("A"), person("B")], contributions: [pay("1", "A", "10000")] });
    const f1 = previewFingerprint(buildSettlementPlan(computeLedger(base)));
    const f2 = previewFingerprint(buildSettlementPlan(computeLedger({ ...base, contributions: [pay("1", "A", "10000"), pay("2", "B", "1")] })));
    expect(f1).not.toBe(f2);
    expect(f1).toBe(previewFingerprint(buildSettlementPlan(computeLedger(base))));
  });
  it("category totals use effective amounts and drop empty/reversed", () => {
    const effective = new Map([["e1", D(300)], ["e2", D(50)]]);
    const out = categoryTotals(
      [{ id: "c1", name: "Food" }, { id: "c2", name: "Fuel" }, { id: "c3", name: "Other" }],
      [{ id: "e1", categoryId: "c1", status: "CONFIRMED" }, { id: "e2", categoryId: "c2", status: "CONFIRMED" }, { id: "e3", categoryId: "c3", status: "REVERSED" }],
      effective,
    );
    expect(out.map((c) => `${c.name}:${c.total}`)).toEqual(["Food:300", "Fuel:50"]);
  });
  it("percent clamps and handles zero", () => {
    expect(percent(D(50), D(200))).toBe(25);
    expect(percent(D(300), D(200))).toBe(100);
    expect(percent(D(5), ZERO)).toBe(0);
    expect(percent(D(-5), D(10))).toBe(0);
  });
});
