import Link from "next/link";
import { Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDate, formatMoney } from "@/lib/finance/format";

export const metadata = { title: "My Trips · TripFund" };

export default async function TripsPage() {
  const user = await requireUser();
  // Ownership filter on every query: an organizer only ever sees their own trips.
  const trips = await db.trip.findMany({
    where: { organizerId: user.id },
    orderBy: { startDate: "desc" },
    include: { _count: { select: { participants: { where: { isActive: true } } } } },
  });

  return (
    <section className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-slate-900">My Trips</h1>
        <>
          <Link href="/trips/new" className={buttonVariants()}><Plus aria-hidden /> New trip</Link>
        </>
      </div>

      {trips.length === 0 ? (
        <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">
          No trips yet. Create your first trip to start tracking contributions and expenses.
        </CardContent></Card>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {trips.map((t) => (
            <li key={t.id}>
              <Link href={`/trips/${t.id}`} className="block rounded-xl border bg-white p-4 shadow-sm transition hover:border-slate-400">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-medium text-slate-900">{t.name}</h2>
                  <Badge variant={t.status === "ACTIVE" ? "default" : "secondary"}>{t.status}</Badge>
                </div>
                <p className="mt-1 text-sm text-slate-500">{t.destination}</p>
                <p className="mt-3 text-xs text-slate-500">
                  {formatDate(t.startDate)} to {formatDate(t.endDate)} · {t._count.participants} participants
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {formatMoney(t.contributionPerPerson, t.currency)} per person
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
