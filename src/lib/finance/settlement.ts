import { fromMinor, sum, toMinor, type Money } from "./money";
import type { Ledger } from "./ledger";

/**
 * Settlement engine (pure). Turns a Ledger into per-participant balances, a
 * reconciliation verdict and a short list of practical transfers.
 * Definitions and the rounding method: docs/ACCOUNTING_RULES.md.
 *
 * Cash model: the organizer holds the group cash pot (GROUP). A participant with a
 * positive balance is owed money, a negative balance owes money, and
 * sum(balances) = group cash. So   payouts (P) - debts (N) = group cash.
 */

export const GROUP = null; // a transfer endpoint of `null` means "the group cash pot"

export interface Transfer {
  /** Participant id paying, or null = paid out of the group cash pot. */
  from: string | null;
  /** Participant id receiving, or null = paid into the group cash pot. */
  to: string | null;
  amount: Money;
}

export interface SettlementBalance {
  participantId: string;
  fullName: string;
  contributions: Money;
  personalExpenses: Money;
  expenseShare: Money;
  netBalance: Money;
}

export interface SettlementPlan {
  balances: SettlementBalance[];
  totalExpenses: Money;
  groupCash: Money;
  /** Sum of positive balances: money participants must receive. */
  owedToParticipants: Money;
  /** Sum of negative balances (as a positive number): money participants must pay in. */
  owedByParticipants: Money;
  /** groupCash - sum(balances). Must be zero; anything else blocks finalization. */
  unallocatedCash: Money;
  reconciled: boolean;
  /** True when group cash is negative: expenses paid from the pot exceeded what was collected. */
  cashShortfall: boolean;
  transfers: Transfer[];
}

export const ROUNDING_METHOD =
  "Total shared expenses are split in integer minor units (0.01). Each participant gets floor(total/N); " +
  "the remaining units go one each to participants ordered by joined date then id.";

export function buildSettlementPlan(ledger: Ledger): SettlementPlan {
  const balances: SettlementBalance[] = ledger.participants.map((p) => ({
    participantId: p.id,
    fullName: p.fullName,
    contributions: p.paid,
    personalExpenses: p.personalPaid,
    expenseShare: p.expenseShare,
    netBalance: p.netBalance,
  }));
  const owedToParticipants = sum(balances.filter((b) => b.netBalance.greaterThan(0)).map((b) => b.netBalance));
  const owedByParticipants = sum(balances.filter((b) => b.netBalance.isNegative()).map((b) => b.netBalance.abs()));
  const unallocatedCash = ledger.groupCash.minus(sum(balances.map((b) => b.netBalance)));

  return {
    balances,
    totalExpenses: ledger.totalExpenses,
    groupCash: ledger.groupCash,
    owedToParticipants,
    owedByParticipants,
    unallocatedCash,
    reconciled: unallocatedCash.isZero(),
    cashShortfall: ledger.groupCash.isNegative(),
    transfers: suggestTransfers(balances.map((b) => ({ id: b.participantId, net: b.netBalance }))),
  };
}

/**
 * Greedy matching, deterministic. Debtors pay creditors directly (largest with largest,
 * ties by id), which settles as much as possible without touching the cash pot. Whatever a
 * creditor is still owed comes out of the group pot; whatever a debtor still owes goes into
 * the pot. Property (tested): for every participant, received - paid = net balance, and the
 * pot's net outflow = group cash.
 */
export function suggestTransfers(balances: { id: string; net: Money }[]): Transfer[] {
  const byAmountThenId = (a: { id: string; minor: bigint }, b: { id: string; minor: bigint }) =>
    a.minor === b.minor ? a.id.localeCompare(b.id) : a.minor > b.minor ? -1 : 1;

  const creditors = balances.filter((b) => b.net.greaterThan(0)).map((b) => ({ id: b.id, minor: toMinor(b.net) })).sort(byAmountThenId);
  const debtors = balances.filter((b) => b.net.isNegative()).map((b) => ({ id: b.id, minor: toMinor(b.net.abs()) })).sort(byAmountThenId);

  const transfers: Transfer[] = [];
  let ci = 0;
  let di = 0;
  while (ci < creditors.length && di < debtors.length) {
    const c = creditors[ci];
    const d = debtors[di];
    const amount = c.minor < d.minor ? c.minor : d.minor;
    transfers.push({ from: d.id, to: c.id, amount: fromMinor(amount) });
    c.minor -= amount;
    d.minor -= amount;
    if (c.minor === 0n) ci++;
    if (d.minor === 0n) di++;
  }
  for (; ci < creditors.length; ci++) {
    if (creditors[ci].minor > 0n) transfers.push({ from: GROUP, to: creditors[ci].id, amount: fromMinor(creditors[ci].minor) });
  }
  for (; di < debtors.length; di++) {
    if (debtors[di].minor > 0n) transfers.push({ from: debtors[di].id, to: GROUP, amount: fromMinor(debtors[di].minor) });
  }
  return transfers;
}

export interface RecordedPayment {
  senderId: string | null;
  receiverId: string | null;
  amount: Money;
}

export interface ParticipantProgress {
  participantId: string;
  netBalance: Money;
  /** Positive: still to receive. Negative: still to pay in. Zero: settled. */
  remaining: Money;
  settled: boolean;
}

export interface Progress {
  participants: ParticipantProgress[];
  /** Cash left in the pot: snapshot group cash + paid in - paid out. Zero when fully settled. */
  cashRemaining: Money;
  /** 0..100, share of the total money that has to move which already has. */
  percentComplete: number;
  allSettled: boolean;
}

/**
 * remaining_i = net_i - (received_i - paid_i). A payment never "double counts": a direct
 * debtor -> creditor transfer reduces both sides, a pot payment reduces only the participant.
 */
export function computeProgress(
  snapshot: { participantId: string; netBalance: Money }[],
  groupCashSnapshot: Money,
  payments: RecordedPayment[],
): Progress {
  const participants: ParticipantProgress[] = snapshot.map((s) => {
    const received = sum(payments.filter((p) => p.receiverId === s.participantId).map((p) => p.amount));
    const paid = sum(payments.filter((p) => p.senderId === s.participantId).map((p) => p.amount));
    const remaining = s.netBalance.minus(received.minus(paid));
    return { participantId: s.participantId, netBalance: s.netBalance, remaining, settled: remaining.isZero() };
  });

  const potIn = sum(payments.filter((p) => p.receiverId === null).map((p) => p.amount));
  const potOut = sum(payments.filter((p) => p.senderId === null).map((p) => p.amount));

  // Total to move = what the participants are owed or owe, counted per participant.
  const totalToMove = sum(snapshot.map((s) => s.netBalance.abs()));
  const stillToMove = sum(participants.map((p) => p.remaining.abs()));
  const percentComplete = totalToMove.isZero()
    ? 100
    : Number(totalToMove.minus(stillToMove).div(totalToMove).mul(100).toDecimalPlaces(0).toString());

  return {
    participants,
    cashRemaining: groupCashSnapshot.plus(potIn).minus(potOut),
    percentComplete,
    allSettled: participants.every((p) => p.settled),
  };
}

/** Canonical string of the numbers a preview shows; finalization recomputes and compares. */
export function previewFingerprint(plan: SettlementPlan): string {
  return JSON.stringify({
    totalExpenses: plan.totalExpenses.toFixed(2),
    groupCash: plan.groupCash.toFixed(2),
    balances: [...plan.balances]
      .sort((a, b) => a.participantId.localeCompare(b.participantId))
      .map((b) => [b.participantId, b.netBalance.toFixed(2)]),
  });
}

