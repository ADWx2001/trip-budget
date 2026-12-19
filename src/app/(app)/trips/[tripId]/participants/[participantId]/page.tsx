import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDate, formatDateTime, formatMoney } from "@/lib/finance/format";
import { loadLedger, requireTrip } from "@/lib/services/core";
import { ActiveToggle, EditParticipantForm } from "../participant-forms";

export const metadata = { title: "Participant · TripFund" };

export default async function ParticipantPage({ params }: { params: Promise<{ tripId: string; participantId: string }> }) {
  const { tripId, participantId } = await params;
  const user = await requireUser();
  const trip = await requireTrip(tripId, user.id);
  const person = await db.participant.findFirst({ where: { id: participantId, tripId } });
  if (!person) notFound();

  const [ledger, payments, spent] = await Promise.all([
    loadLedger(tripId),
    db.contribution.findMany({ where: { tripId, participantId }, orderBy: { paidAt: "desc" } }),
    db.expense.findMany({ where: { tripId, paidById: participantId }, include: { category: true }, orderBy: { incurredAt: "desc" } }),
  ]);
  const l = ledger.participants.find((p) => p.id === participantId);
  const m = (x: Parameters<typeof formatMoney>[0]) => formatMoney(x, trip.currency);
  const locked = trip.status === "COMPLETED" || trip.status === "ARCHIVED";

  // One merged timeline of everything this person did, newest first.
  const timeline = [
    ...payments.map((p) => ({ at: p.paidAt, kind: "Payment", text: `${m(p.amount)} via ${p.method.replace("_", " ").toLowerCase()}`, reversed: p.status === "REVERSED" })),
    ...spent.map((e) => ({ at: e.incurredAt, kind: "Paid expense", text: `${e.description} (${e.category.name}) ${m(e.amount)}${e.paymentSource === "PERSONAL" ? "" : " [group fund]"}`, reversed: e.status === "REVERSED" })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <h2 className="text-xl font-semibold">{person.fullName}</h2>
        {!person.isActive ? <Badge variant="secondary">Inactive</Badge> : null}
      </div>

      {l ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          {[
            ["Expected contribution", m(l.expected), "expected"],
            ["Contributions paid", m(l.paid), "paid"],
            ["Outstanding", m(l.outstanding), "outstanding"],
            ["Personal expenses paid", m(l.personalPaid), "personal"],
            ["Equal expense share", m(l.expenseShare), "share"],
            ["Settlement balance", m(l.netBalance), "net"],
          ].map(([label, value, id]) => (
            <Card key={id} className="gap-1 py-4">
              <CardHeader className="px-4"><CardTitle className="text-xs font-medium text-muted-foreground">{label}</CardTitle></CardHeader>
              <CardContent className="px-4">
                <p data-testid={`p-${id}`} className={`text-lg font-semibold tabular-nums ${id === "net" ? (l.netBalance.isNegative() ? "text-red-700" : l.netBalance.isZero() ? "" : "text-green-700") : ""}`}>{value}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Inactive participants are excluded from the financial roster.</p>
      )}
      {l && !l.overpaid.isZero() ? (
        <p className="text-sm text-amber-700">Overpaid by {m(l.overpaid)}; the excess is kept as a credit.</p>
      ) : null}

      <Card>
        <CardHeader><CardTitle className="text-base">Timeline</CardTitle></CardHeader>
        <CardContent>
          {timeline.length === 0 ? <p className="text-sm text-muted-foreground">No activity yet.</p> : (
            <ul className="divide-y text-sm">
              {timeline.map((t, i) => (
                <li key={i} className={`flex flex-wrap justify-between gap-2 py-2 ${t.reversed ? "text-slate-400 line-through" : ""}`}>
                  <span><span className="font-medium">{t.kind}</span> · {t.text}{t.reversed ? " (reversed)" : ""}</span>
                  <span className="text-slate-500">{formatDateTime(t.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <p className="text-xs text-slate-500">Joined {formatDate(person.joinedAt)}. Settlement payments appear here once the settlement phase is built.</p>
      <EditParticipantForm tripId={tripId} participantId={participantId} fullName={person.fullName} phone={person.phone ?? ""} disabled={locked} />
      <ActiveToggle tripId={tripId} participantId={participantId} active={person.isActive} disabled={locked} />
    </div>
  );
}
