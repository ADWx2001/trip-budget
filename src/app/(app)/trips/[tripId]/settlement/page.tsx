import { randomUUID } from "node:crypto";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDate, formatDateTime, formatMoney, todayIso } from "@/lib/finance/format";
import { D, ZERO, sum, type Money } from "@/lib/finance/money";
import { buildSettlementPlan, computeProgress, previewFingerprint, type SettlementPlan } from "@/lib/finance/settlement";
import { loadLedger, requireTrip } from "@/lib/services/core";
import { getLatestSettlement } from "@/lib/services/settlement";
import { FinalizeForm, PreviewForm, ReopenForm, StartForm, TransferPayForm } from "./settlement-forms";

export const metadata = { title: "Settlement · TripFund" };

interface StoredTransfer { from: string | null; to: string | null; amount: string }
interface Rules { currency?: string; contributionPerPerson?: string; participantCount?: number; roundingMethod?: string; transfers?: StoredTransfer[]; preview?: { fingerprint?: string } }

export default async function SettlementPage({ params }: { params: Promise<{ tripId: string }> }) {
  const { tripId } = await params;
  const user = await requireUser();
  const trip = await requireTrip(tripId, user.id);
  const m = (x: Money) => formatMoney(x, trip.currency);

  const [settlement, people, history, audit] = await Promise.all([
    getLatestSettlement(tripId),
    db.participant.findMany({ where: { tripId }, select: { id: true, fullName: true } }),
    db.settlement.findMany({ where: { tripId }, orderBy: { createdAt: "desc" }, select: { id: true, status: true, createdAt: true, finalizedAt: true, groupCashSnapshot: true } }),
    db.auditLog.findMany({ where: { tripId, entityType: { in: ["Settlement", "SettlementPayment"] } }, orderBy: { createdAt: "desc" }, take: 30 }),
  ]);
  const name = (id: string | null) => (id === null ? "Group cash" : people.find((p) => p.id === id)?.fullName ?? "?");
  const finalized = settlement && (settlement.status === "FINALIZED" || settlement.status === "SETTLED");
  const live: SettlementPlan = buildSettlementPlan(await loadLedger(tripId));
  const rules = (settlement?.rulesSnapshot ?? null) as Rules | null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-xl font-semibold">Settlement</h2>
        <Badge data-testid="settlement-status" variant={settlement?.status === "SETTLED" ? "default" : "secondary"}>{settlement?.status ?? "NOT STARTED"}</Badge>
      </div>

      {!finalized ? (
        <>
          <p className="text-sm text-muted-foreground">
            {settlement ? "This is a live preview from confirmed transactions. Nothing is locked until you finalize." : "Preview how the trip would settle today. Start a settlement when the trip is over."}
          </p>
          <PlanView plan={live} m={m} />
          {settlement ? (
            <div className="space-y-4">
              {settlement.status === "PREVIEW" && rules?.preview?.fingerprint !== previewFingerprint(live) ? (
                <p role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-testid="stale-preview">
                  The figures changed since you last reviewed the preview. Refresh the preview before finalizing.
                </p>
              ) : null}
              <PreviewForm tripId={tripId} settlementId={settlement.id} label={settlement.status === "DRAFT" ? "Review preview" : "Refresh preview"} />
              {settlement.status === "PREVIEW" ? <FinalizeForm tripId={tripId} settlementId={settlement.id} canFinalize={live.reconciled} /> : (
                <p className="text-sm text-muted-foreground">Review the preview to unlock finalization.</p>
              )}
            </div>
          ) : trip.status === "PLANNING" || trip.status === "ACTIVE" ? (
            <StartForm tripId={tripId} />
          ) : (
            <p className="text-sm text-muted-foreground">This trip is {trip.status.toLowerCase()} and cannot start a settlement.</p>
          )}
        </>
      ) : (
        <FinalizedView
          tripId={tripId} tripCurrency={trip.currency} settlement={settlement} rules={rules} name={name} m={m}
        />
      )}

      <section className="space-y-3" aria-label="Settlement history">
        <h3 className="font-medium">Settlement history</h3>
        {history.length === 0 ? <p className="text-sm text-muted-foreground">No settlements yet.</p> : (
          <ul className="divide-y rounded-xl border bg-white text-sm" data-testid="settlement-history">
            {history.map((h) => (
              <li key={h.id} className="flex flex-wrap justify-between gap-2 p-3">
                <span><Badge variant="secondary" className="mr-2">{h.status}</Badge>Started {formatDate(h.createdAt)}{h.finalizedAt ? ` · finalized ${formatDateTime(h.finalizedAt)}` : ""}</span>
                {h.groupCashSnapshot ? <span className="tabular-nums">Group cash {m(h.groupCashSnapshot)}</span> : null}
              </li>
            ))}
          </ul>
        )}
        {audit.length > 0 ? (
          <ul className="divide-y rounded-xl border bg-white text-sm" data-testid="settlement-audit">
            {audit.map((a) => (
              <li key={a.id} className="flex justify-between gap-2 p-3"><span>{a.entityType} · {a.action}</span><span className="text-slate-500">{formatDateTime(a.createdAt)}</span></li>
            ))}
          </ul>
        ) : null}
      </section>
    </div>
  );
}

function PlanView({ plan, m }: { plan: SettlementPlan; m: (x: Money) => string }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Total shared expenses", m(plan.totalExpenses), "plan-expenses"],
          ["Group cash", m(plan.groupCash), "plan-cash"],
          ["Owed to participants", m(plan.owedToParticipants), "plan-owed-to"],
          ["Owed by participants", m(plan.owedByParticipants), "plan-owed-by"],
        ].map(([label, value, id]) => (
          <Card key={id} className="gap-1 py-4">
            <CardHeader className="px-4"><CardTitle className="text-xs font-medium text-muted-foreground">{label}</CardTitle></CardHeader>
            <CardContent className="px-4"><p data-testid={id} className="text-lg font-semibold tabular-nums">{value}</p></CardContent>
          </Card>
        ))}
      </div>

      {plan.reconciled ? (
        <p className="rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-800" data-testid="reconcile-ok">
          Reconciled: participant balances add up to group cash. Unallocated cash: {m(plan.unallocatedCash)}.
        </p>
      ) : (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800" data-testid="reconcile-error">
          Reconciliation error: balances do not add up to group cash. Unallocated cash: {m(plan.unallocatedCash)}. Finalization is blocked.
        </p>
      )}
      {plan.cashShortfall ? (
        <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Group cash is short by {m(plan.groupCash.abs())}: more was paid from the group fund than collected, so participants owe money into the pot.
        </p>
      ) : null}

      <ul className="divide-y rounded-xl border bg-white" data-testid="plan-balances">
        {plan.balances.map((b) => (
          <li key={b.participantId} className="grid gap-1 p-3 text-sm sm:grid-cols-5 sm:items-center" data-testid={`balance-${b.fullName}`}>
            <span className="font-medium">{b.fullName}</span>
            <span className="tabular-nums text-slate-600">Paid {m(b.contributions)}</span>
            <span className="tabular-nums text-slate-600">Personal {m(b.personalExpenses)}</span>
            <span className="tabular-nums text-slate-600">Share {m(b.expenseShare)}</span>
            <span className={`tabular-nums font-semibold ${b.netBalance.isNegative() ? "text-red-700" : b.netBalance.isZero() ? "" : "text-green-700"}`} data-testid={`net-${b.fullName}`}>
              {b.netBalance.isNegative() ? "Owes " : b.netBalance.isZero() ? "Settled " : "Receives "}{m(b.netBalance.abs())}
            </span>
          </li>
        ))}
      </ul>

      <div>
        <h3 className="mb-2 font-medium">Suggested transfers</h3>
        {plan.transfers.length === 0 ? <p className="text-sm text-muted-foreground">Nobody needs to pay anyone.</p> : (
          <ul className="space-y-1 text-sm" data-testid="plan-transfers">
            {plan.transfers.map((t, i) => (
              <li key={i}>{plan.balances.find((b) => b.participantId === t.from)?.fullName ?? "Group cash"} pays {plan.balances.find((b) => b.participantId === t.to)?.fullName ?? "Group cash"} <span className="tabular-nums font-medium">{m(t.amount)}</span></li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

type FinalSettlement = NonNullable<Awaited<ReturnType<typeof getLatestSettlement>>>;

function FinalizedView({
  tripId, tripCurrency, settlement, rules, name, m,
}: {
  tripId: string; tripCurrency: string; settlement: FinalSettlement; rules: Rules | null;
  name: (id: string | null) => string; m: (x: Money) => string;
}) {
  const rows = settlement.participants;
  const payments = settlement.payments;
  const progress = computeProgress(
    rows.map((r) => ({ participantId: r.participantId, netBalance: r.netBalance })),
    settlement.groupCashSnapshot ?? ZERO,
    payments.map((p) => ({ senderId: p.senderId, receiverId: p.receiverId, amount: p.amount })),
  );
  const remaining = (id: string) => progress.participants.find((p) => p.participantId === id)?.remaining ?? ZERO;
  const today = todayIso();
  const open = settlement.status === "FINALIZED";
  void tripCurrency;

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Finalized {settlement.finalizedAt ? formatDateTime(settlement.finalizedAt) : ""}. Contribution {rules?.contributionPerPerson} x {rules?.participantCount} participants. Financial records are locked.
      </p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Total shared expenses", m(settlement.totalExpensesSnapshot ?? ZERO), "final-expenses"],
          ["Group cash at finalization", m(settlement.groupCashSnapshot ?? ZERO), "final-cash"],
          ["Cash still in the pot", m(progress.cashRemaining), "final-cash-remaining"],
          ["Settled", `${progress.percentComplete}%`, "final-progress"],
        ].map(([label, value, id]) => (
          <Card key={id} className="gap-1 py-4">
            <CardHeader className="px-4"><CardTitle className="text-xs font-medium text-muted-foreground">{label}</CardTitle></CardHeader>
            <CardContent className="px-4"><p data-testid={id} className="text-lg font-semibold tabular-nums">{value}</p></CardContent>
          </Card>
        ))}
      </div>
      <div role="progressbar" aria-label="Settlement progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.percentComplete} className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full bg-teal-600" style={{ width: `${progress.percentComplete}%` }} />
      </div>

      <ul className="divide-y rounded-xl border bg-white" data-testid="final-balances">
        {rows.map((r) => {
          const rem = remaining(r.participantId);
          return (
            <li key={r.id} className="grid gap-1 p-3 text-sm sm:grid-cols-5 sm:items-center" data-testid={`final-${r.participant.fullName}`}>
              <span className="font-medium">{r.participant.fullName}</span>
              <span className="tabular-nums text-slate-600">Paid {m(r.contributionSnapshot)}</span>
              <span className="tabular-nums text-slate-600">Personal {m(r.personalExpenseSnapshot)}</span>
              <span className="tabular-nums text-slate-600">Share {m(r.expenseShare)}</span>
              <span className="flex items-center gap-2">
                <span className={`tabular-nums font-semibold ${r.netBalance.isNegative() ? "text-red-700" : r.netBalance.isZero() ? "" : "text-green-700"}`}>
                  {r.netBalance.isNegative() ? "Owes " : r.netBalance.isZero() ? "Square " : "Receives "}{m(r.netBalance.abs())}
                </span>
                <Badge data-testid={`status-${r.participant.fullName}`} variant={rem.isZero() ? "default" : "secondary"}>{rem.isZero() ? "SETTLED" : `Pending ${m(rem.abs())}`}</Badge>
              </span>
            </li>
          );
        })}
      </ul>

      <section className="space-y-2">
        <h3 className="font-medium">Suggested transfers</h3>
        {(rules?.transfers ?? []).length === 0 ? <p className="text-sm text-muted-foreground">No transfers needed.</p> : (
          <ul className="space-y-3" data-testid="final-transfers">
            {(rules?.transfers ?? []).map((t, i) => {
              const amount = D(t.amount);
              const alreadyPaid = sum(payments.filter((p) => p.senderId === t.from && p.receiverId === t.to).map((p) => p.amount));
              let payable = amount.minus(alreadyPaid);
              if (t.from) payable = payable.lessThan(remaining(t.from).abs()) ? payable : remaining(t.from).abs();
              if (t.to) payable = payable.lessThan(remaining(t.to)) ? payable : remaining(t.to);
              if (t.from === null && payable.greaterThan(progress.cashRemaining)) payable = progress.cashRemaining.isNegative() ? ZERO : progress.cashRemaining;
              const done = payable.lessThanOrEqualTo(0);
              return (
                <li key={i} className="rounded-xl border bg-white p-3 text-sm" data-testid="transfer-row">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span>{name(t.from)} pays {name(t.to)} <span className="font-medium tabular-nums">{m(amount)}</span></span>
                    {done ? <Badge>Done</Badge> : <span className="text-muted-foreground">Payable now {m(payable)}</span>}
                  </div>
                  {open && !done ? (
                    <TransferPayForm tripId={tripId} settlementId={settlement.id} fromId={t.from ?? "GROUP"} toId={t.to ?? "GROUP"}
                      amount={payable.toFixed(2)} today={today} idempotencyKey={randomUUID()} />
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="font-medium">Recorded settlement payments</h3>
        {payments.length === 0 ? <p className="text-sm text-muted-foreground">No payments recorded yet.</p> : (
          <ul className="divide-y rounded-xl border bg-white text-sm" data-testid="final-payments">
            {payments.map((p) => (
              <li key={p.id} className="flex flex-wrap justify-between gap-2 p-3">
                <span>{name(p.senderId)} paid {name(p.receiverId)} <span className="tabular-nums font-medium">{m(p.amount)}</span> <span className="text-slate-500">({p.method.replace("_", " ").toLowerCase()}{p.reference ? `, ${p.reference}` : ""})</span></span>
                <span className="text-slate-500">{formatDate(p.paidAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {open && payments.length === 0 ? <ReopenForm tripId={tripId} settlementId={settlement.id} /> : null}
      <p className="text-xs text-muted-foreground">Rounding: {rules?.roundingMethod}</p>
    </div>
  );
}
