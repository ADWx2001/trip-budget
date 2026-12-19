import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { formatDate, plainAmount } from "@/lib/finance/format";
import { requireTrip } from "@/lib/services/core";
import { changeStatusAction } from "../../actions";
import { TripForm } from "../../trip-form";

export const metadata = { title: "Trip settings · TripFund" };

const NEXT: Record<string, { to: "ACTIVE" | "COMPLETED" | "ARCHIVED"; label: string }[]> = {
  PLANNING: [{ to: "ACTIVE", label: "Start trip (Active)" }, { to: "ARCHIVED", label: "Archive" }],
  ACTIVE: [{ to: "COMPLETED", label: "Mark completed" }, { to: "ARCHIVED", label: "Archive" }],
  COMPLETED: [{ to: "ARCHIVED", label: "Archive" }],
  ARCHIVED: [],
};

export default async function TripSettingsPage({ params }: { params: Promise<{ tripId: string }> }) {
  const { tripId } = await params;
  const user = await requireUser();
  const trip = await requireTrip(tripId, user.id);
  const locked = trip.status === "COMPLETED" || trip.status === "ARCHIVED";

  return (
    <div className="space-y-8">
      <TripForm
        tripId={tripId}
        locked={locked}
        defaults={{
          name: trip.name, destination: trip.destination,
          startDate: formatDate(trip.startDate), endDate: formatDate(trip.endDate),
          estimatedBudget: plainAmount(trip.estimatedBudget), currency: trip.currency,
          contributionPerPerson: plainAmount(trip.contributionPerPerson),
        }}
      />
      <div className="space-y-2">
        <h2 className="text-base font-semibold">Trip status</h2>
        <p className="text-sm text-muted-foreground">
          Completed and archived trips lock their payments and expenses against editing.
        </p>
        <div className="flex flex-wrap gap-2">
          {NEXT[trip.status].map((n) => (
            <form key={n.to} action={changeStatusAction.bind(null, tripId, n.to)}>
              <Button type="submit" variant="outline">{n.label}</Button>
            </form>
          ))}
          {NEXT[trip.status].length === 0 ? <p className="text-sm text-muted-foreground">No further status changes.</p> : null}
        </div>
      </div>
    </div>
  );
}
