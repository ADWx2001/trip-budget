import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";

export const metadata = { title: "My Trips · TripFund" };

export default async function TripsPage() {
  const user = await requireUser();
  // Ownership filter on every query: an organizer only ever sees their own trips.
  const trips = await db.trip.findMany({
    where: { organizerId: user.id },
    orderBy: { startDate: "desc" },
    select: { id: true, name: true, destination: true, status: true },
  });

  return (
    <section>
      <h1 className="text-2xl font-semibold text-slate-900">My Trips</h1>
      {trips.length === 0 ? (
        <p className="mt-4 text-sm text-slate-500">
          No trips yet. Trip creation arrives in Phase 2.
        </p>
      ) : (
        <ul className="mt-4 space-y-2">
          {trips.map((t) => (
            <li key={t.id} className="rounded-md border border-slate-200 bg-white p-3 text-sm">
              {t.name} · {t.destination} · {t.status}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
