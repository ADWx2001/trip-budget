import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/session";
import { formatMoney } from "@/lib/finance/format";
import { loadLedger, requireTrip } from "@/lib/services/core";

export const metadata = { title: "Trip overview · TripFund" };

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

// Phase 4 overview: server-computed from persisted rows. The full dashboard
// (charts, recent activity) is Phase 5.
export default async function TripOverviewPage({ params }: { params: Promise<{ tripId: string }> }) {
  const { tripId } = await params;
  const user = await requireUser();
  const trip = await requireTrip(tripId, user.id);
  const ledger = await loadLedger(tripId);
  const m = (x: Parameters<typeof formatMoney>[0]) => formatMoney(x, trip.currency);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat testId="stat-budget" label="Planned budget" value={m(trip.estimatedBudget)} />
        <Stat testId="stat-expected" label="Expected collection" value={m(ledger.expectedCollection)} />
        <Stat testId="stat-collected" label="Total collected" value={m(ledger.totalCollected)} tone="good" />
        <Stat testId="stat-outstanding" label="Outstanding" value={m(ledger.totalOutstanding)} tone={ledger.totalOutstanding.isZero() ? undefined : "bad"} />
        <Stat testId="stat-expenses" label="Total expenses" value={m(ledger.totalExpenses)} />
        <Stat testId="stat-group-cash" label="Group cash" value={m(ledger.groupCash)} />
        <Stat testId="stat-budget-remaining" label="Budget remaining" value={m(ledger.budgetRemaining)} tone={ledger.budgetRemaining.isNegative() ? "bad" : undefined} />
        <Stat testId="stat-reconciled" label="Reconciliation" value={ledger.reconciliation.ok ? "Balanced" : `Off by ${m(ledger.reconciliation.difference)}`} tone={ledger.reconciliation.ok ? "good" : "bad"} />
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Participants</CardTitle></CardHeader>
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
