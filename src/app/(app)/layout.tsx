import Link from "next/link";
import { LayoutDashboard, Luggage, Settings } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { logoutAction } from "@/app/login/actions";

const NAV = [
  { href: "/trips", label: "My Trips", icon: Luggage },
  { href: "/settings", label: "Settings", icon: Settings },
];

// Every route under (app) requires a valid server-side session.
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();

  return (
    <div className="min-h-dvh bg-slate-50 md:grid md:grid-cols-[14rem_1fr]">
      <aside className="hidden border-r border-slate-200 bg-white p-4 md:block">
        <div className="mb-6 flex items-center gap-2 font-semibold text-slate-900">
          <LayoutDashboard className="size-5" aria-hidden /> TripFund
        </div>
        <nav className="space-y-1" aria-label="Main">
          {NAV.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-slate-700 hover:bg-slate-100"
            >
              <Icon className="size-4" aria-hidden /> {label}
            </Link>
          ))}
        </nav>
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
          <nav className="flex gap-4 md:hidden" aria-label="Mobile">
            {NAV.map(({ href, label }) => (
              <Link key={href} href={href} className="text-sm font-medium text-slate-700">
                {label}
              </Link>
            ))}
          </nav>
          <span className="ml-auto mr-3 hidden text-sm text-slate-500 sm:inline">{user.name}</span>
          <form action={logoutAction} className="max-md:ml-auto">
            <button type="submit" className="rounded-md border border-slate-300 px-3 py-1.5 text-sm">
              Sign out
            </button>
          </form>
        </header>
        <main className="flex-1 p-4 md:p-8">{children}</main>
      </div>
    </div>
  );
}
