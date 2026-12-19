import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatMoney } from "@/lib/finance/format";
import { ZERO } from "@/lib/finance/money";
import { loadLedger, requireTrip } from "@/lib/services/core";
import { AddParticipantForm } from "./participant-forms";

export const metadata = { title: "Participants · TripFund" };

export default async function ParticipantsPage({ params }: { params: Promise<{ tripId: string }> }) {
  const { tripId } = await params;
  const user = await requireUser();
  const trip = await requireTrip(tripId, user.id);
  const [people, ledger] = await Promise.all([
    db.participant.findMany({ where: { tripId }, orderBy: [{ joinedAt: "asc" }, { id: "asc" }] }),
    loadLedger(tripId),
  ]);
  const byId = new Map(ledger.participants.map((p) => [p.id, p]));
  const m = (x: typeof ZERO) => formatMoney(x, trip.currency);
  const locked = trip.status === "COMPLETED" || trip.status === "ARCHIVED";

  return (
    <div className="space-y-6">
      <AddParticipantForm tripId={tripId} disabled={locked} />

      {people.length === 0 ? (
        <p className="text-sm text-muted-foreground">No participants yet.</p>
      ) : (
        <ul className="divide-y rounded-xl border bg-white">
          {people.map((p) => {
            const l = byId.get(p.id);
            return (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm" data-testid={`participant-${p.fullName}`}>
                <div>
                  <Link href={`/trips/${tripId}/participants/${p.id}`} className="font-medium hover:underline">{p.fullName}</Link>
                  {p.phone ? <span className="ml-2 text-slate-500">{p.phone}</span> : null}
                  {!p.isActive ? <Badge variant="secondary" className="ml-2">Inactive</Badge> : null}
                </div>
                {l ? (
                  <div className="flex items-center gap-3 tabular-nums">
                    <span>Paid {m(l.paid)}</span>
                    <span className={l.outstanding.isZero() ? "text-green-700" : "text-red-700"}>
                      {l.outstanding.isZero() ? "Paid up" : `Owes ${m(l.outstanding)}`}
                    </span>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
