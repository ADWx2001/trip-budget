import { requireUser } from "@/lib/auth/session";

export const metadata = { title: "Settings · TripFund" };

export default async function SettingsPage() {
  const user = await requireUser();
  return (
    <section>
      <h1 className="text-2xl font-semibold text-slate-900">Settings</h1>
      <p className="mt-4 text-sm text-slate-600">Signed in as {user.email}</p>
    </section>
  );
}
