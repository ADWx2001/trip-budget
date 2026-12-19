import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { TripTabs } from "@/components/trip-tabs";
import { requireUser } from "@/lib/auth/session";
import { requireTrip } from "@/lib/services/core";
import { formatDate } from "@/lib/finance/format";

// The layout re-checks ownership for every request under /trips/[tripId]/*.
// Pages below ALSO call requireTrip themselves: layouts do not re-run on client navigation.
export default async function TripLayout({
  children, params,
}: { children: React.ReactNode; params: Promise<{ tripId: string }> }) {
  const { tripId } = await params;
  const user = await requireUser();
  const trip = await requireTrip(tripId, user.id);

  return (
    <div className="space-y-5">
      <div>
        <Link href="/trips" className="text-sm text-slate-500 hover:underline">All trips</Link>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold text-slate-900">{trip.name}</h1>
          <Badge variant={trip.status === "ACTIVE" ? "default" : "secondary"}>{trip.status}</Badge>
        </div>
        <p className="text-sm text-slate-500">
          {trip.destination} · {formatDate(trip.startDate)} to {formatDate(trip.endDate)}
        </p>
      </div>
      <TripTabs tripId={tripId} />
      {children}
    </div>
  );
}
