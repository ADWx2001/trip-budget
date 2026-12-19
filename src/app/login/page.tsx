import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in · TripFund" };

export default async function LoginPage() {
  if (await getCurrentUser()) redirect("/trips");

  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-semibold text-slate-900">TripFund</h1>
        <p className="mt-1 text-sm text-slate-500">Organizer sign in</p>
        <LoginForm />
      </div>
    </main>
  );
}
