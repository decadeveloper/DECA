import { AdminNav } from "@/components/admin/nav";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { getQueue } from "@/server/admin/console";
import { signOut } from "@/server/auth/actions";
import { requireRole } from "@/server/auth/session";

export const dynamic = "force-dynamic";

export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = await requireRole(["admin", "super_admin"]); const queue = await getQueue();
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-line bg-surface/95 px-4 py-3 backdrop-blur lg:px-8">
        <a href="/admin" aria-label="DECA administration home" className="flex items-center gap-2"><Logo className="h-6" /><span className="font-semibold text-ink-muted">Admin</span></a>
        <form action={signOut} className="flex items-center gap-3"><span className="hidden text-sm text-ink-muted sm:inline">{user.fullName || user.email}{user.role === "super_admin" ? " (super admin)" : ""}</span><Button size="sm" variant="secondary">Sign out</Button></form>
      </header>
      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-6 pb-16 lg:grid-cols-[13rem_1fr] lg:gap-8 lg:px-8 lg:py-8"><aside className="min-w-0 lg:sticky lg:top-20 lg:self-start"><AdminNav queue={queue} /></aside><main className="min-w-0">{children}</main></div>
    </div>
  );
}
