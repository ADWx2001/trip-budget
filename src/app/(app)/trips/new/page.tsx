import { requireUser } from "@/lib/auth/session";
import { TripForm } from "../trip-form";

export const metadata = { title: "New trip · TripFund" };

export default async function NewTripPage() {
  await requireUser();
  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-semibold text-slate-900">New trip</h1>
      <TripForm
        defaults={{ name: "", destination: "", startDate: "", endDate: "", estimatedBudget: "", currency: "LKR", contributionPerPerson: "" }}
      />
    </section>
  );
}
