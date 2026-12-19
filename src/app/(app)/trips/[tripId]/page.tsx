import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ExpenseBreakdownChart, MoneyOverviewChart, type ChartDatum } from "@/components/dashboard-charts";
import { requireUser } from "@/lib/auth/session";
import { percent } from "@/lib/finance/dashboard";
import { formatDateTime, formatMoney } from "@/lib/finance/format";
import type { Money } from "@/lib/finance/money";
import { requireTrip } from "@/lib/services/core";
import { loadDashboard } from "@/lib/services/dashboard";

export const metadata = { title: "Dashboard · TripFund" };

function Stat({ label, value, tone, testId }: { label: string; value: string; tone?: "good" | "bad"; testId: string }) {
  return (
    <Card className="gap-1 py-4">
      <CardHeader className="px-4"><CardTitle className="text-xs font-medium text-muted-foreground">{label}</CardTitle></CardHeader>
      <CardContent className="px-4">
        <p data-testid={testId} className={`text-lg font-semibold tabular-nums ${tone === "good" ? "text-green-700" : tone === "bad" ? "text-red-700" : "text-slate-900"}`}>
          {value}
        </p>
      </CardContent>
    </Card>
  );
}

function Progress({ label, pct, detail, testId, danger }: { label: string; pct: number; detail: string; testId: string; danger?: boolean }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-medium">{label}</span>
        <span className="text-muted-foreground" data-testid={`${testId}-detail`}>{detail}</span>
      </div>
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} data-testid={testId}
        className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
        <div className={`h-full rounded-full ${danger ? "bg-red-500" : "bg-teal-600"}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

// Every figure comes from loadDashboard() -> the shared ledger over persisted rows.
export default async function TripDashboardPage({ params }: { params: Promise<{ tripId: string }> }) {
  const { tripId } = await params;
  const user = await requireUser();
  const trip = await requireTrip(tripId, user.id);
  const { ledger, plan, categoryBreakdown, recent } = await loadDashboard(tripId);
  const m = (x: Money) => formatMoney(x, trip.currency);
  // Display-only conversion for chart geometry.
  const num = (x: Money) => Number(x.toFixed(2));

  const collectedPct = percent(ledger.totalCollected, ledger.expectedCollection);
  const budgetPct = percent(ledger.totalExpenses, trip.estimatedBudget);
  const overBudget = ledger.budgetRemaining.isNegative();

  const categoryData: ChartDatum[] = categoryBreakdown.map((c) => ({ name: c.name, value: num(c.total), label: m(c.total) }));
  const overviewData: ChartDatum[] = [
    { name: "Expected", value: num(ledger.expectedCollection), label: m(ledger.expectedCollection) },
    { name: "Collected", value: num(ledger.totalCollected), label: m(ledger.totalCollected) },
    { name: "Expenses", value: num(ledger.totalExpenses), label: m(ledger.totalExpenses) },
    { name: "Group cash", value: num(ledger.groupCash), label: m(ledger.groupCash) },
  ];
  const owing = ledger.participants.filter((p) => p.outstanding.greaterThan(0));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-end gap-2 text-sm" data-testid="report-links">
        <span className="text-muted-foreground">Download report:</span>
        {(["pdf", "xlsx", "csv"] as const).map((f) => (
          <a key={f} href={`/api/trips/${tripId}/report?format=${f}`} className="rounded-md border px-2.5 py-1 font-medium uppercase hover:bg-slate-50">{f}</a>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat testId="stat-budget" label="Planned budget" value={m(trip.estimatedBudget)} />
        <Stat testId="stat-expected" label="Expected collection" value={m(ledger.expectedCollection)} />
        <Stat testId="stat-collected" label="Total collected" value={m(ledger.totalCollected)} tone="good" />
        <Stat testId="stat-outstanding" label="Outstanding" value={m(ledger.totalOutstanding)} tone={ledger.totalOutstanding.isZero() ? undefined : "bad"} />
        <Stat testId="stat-expenses" label="Total expenses" value={m(ledger.totalExpenses)} />
        <Stat testId="stat-group-cash" label="Group cash" value={m(ledger.groupCash)} tone={ledger.groupCash.isNegative() ? "bad" : undefined} />
        <Stat testId="stat-budget-remaining" label="Budget remaining" value={m(ledger.budgetRemaining)} tone={overBudget ? "bad" : undefined} />
        <Stat testId="stat-reconciled" label="Reconciliation" value={ledger.reconciliation.ok ? "Balanced" : `Off by ${m(ledger.reconciliation.difference)}`} tone={ledger.reconciliation.ok ? "good" : "bad"} />
        <Stat testId="stat-owed-to" label="Settlement: owed to participants" value={m(plan.owedToParticipants)} tone={plan.owedToParticipants.isZero() ? undefined : "good"} />
        <Stat testId="stat-owed-by" label="Settlement: owed by participants" value={m(plan.owedByParticipants)} tone={plan.owedByParticipants.isZero() ? undefined : "bad"} />
      </div>

      <Card>
        <CardContent className="grid gap-5 pt-6 md:grid-cols-2">
          <Progress testId="progress-collection" label="Collection progress" pct={collectedPct}
            detail={`${m(ledger.totalCollected)} of ${m(ledger.expectedCollection)}`} />
          <Progress testId="progress-budget" label="Budget utilization" pct={budgetPct} danger={overBudget}
            detail={`${m(ledger.totalExpenses)} of ${m(trip.estimatedBudget)}`} />
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Expenses by category</CardTitle></CardHeader>
          <CardContent>
            <ExpenseBreakdownChart data={categoryData} />
            {categoryBreakdown.length > 0 ? (
              <ul className="mt-2 divide-y text-sm" aria-label="Category totals">
                {categoryBreakdown.map((c) => (
                  <li key={c.categoryId} className="flex justify-between py-1.5"><span>{c.name}</span><span className="tabular-nums" data-testid={`cat-${c.name}`}>{m(c.total)}</span></li>
                ))}
              </ul>
            ) : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Money overview</CardTitle></CardHeader>
          <CardContent><MoneyOverviewChart data={overviewData} /></CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Recent transactions</CardTitle></CardHeader>
          <CardContent>
            {recent.length === 0 ? <p className="text-sm text-muted-foreground">Nothing recorded yet.</p> : (
              <ul className="divide-y text-sm" data-testid="recent-list">
                {recent.map((t) => (
                  <li key={`${t.kind}-${t.id}`} className={`flex items-center justify-between gap-2 py-2 ${t.reversed ? "text-slate-400 line-through" : ""}`}>
                    <span><Badge variant="secondary" className="mr-2">{t.kind}</Badge>{t.label}</span>
                    <span className="text-right tabular-nums">
                      <span className={t.reversed ? "" : t.direction === 1 ? "text-green-700" : "text-slate-900"}>{t.direction === 1 ? "+" : "-"}{m(t.amount)}</span>
                      <span className="block text-xs text-slate-500">{formatDateTime(t.at)}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="text-base">Outstanding payments</CardTitle></CardHeader>
          <CardContent>
            {ledger.participantCount === 0 ? (
              <p className="text-sm text-muted-foreground">Add participants to start tracking contributions.</p>
            ) : owing.length === 0 ? (
              <p className="text-sm text-green-700" data-testid="no-outstanding">Everyone has paid their contribution.</p>
            ) : (
              <ul className="divide-y text-sm" data-testid="outstanding-list">
                {owing.map((p) => (
                  <li key={p.id} className="flex justify-between py-2"><Link href={`/trips/${tripId}/participants/${p.id}`} className="hover:underline">{p.fullName}</Link><span className="tabular-nums text-red-700">{m(p.outstanding)}</span></li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Participant payment status</CardTitle></CardHeader>
        <CardContent>
          {ledger.participants.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No participants yet. <Link className="underline" href={`/trips/${tripId}/participants`}>Add participants</Link> to see contribution status.
            </p>
          ) : (
            <ul className="divide-y">
              {ledger.participants.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm" data-testid={`participant-row-${p.fullName}`}>
                  <Link href={`/trips/${tripId}/participants/${p.id}`} className="font-medium hover:underline">{p.fullName}</Link>
                  <span className="flex flex-wrap items-center gap-2 tabular-nums">
                    <span>Paid {m(p.paid)}</span>
                    {p.outstanding.isZero() ? <Badge className="bg-green-100 text-green-800 hover:bg-green-100">Paid up</Badge>
                      : <Badge className="bg-red-100 text-red-800 hover:bg-red-100">Owes {m(p.outstanding)}</Badge>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
