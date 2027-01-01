import { redirect } from "next/navigation";
import { TwoStep } from "@/components/two-step";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/server/auth/actions";
import { getSessionUser } from "@/server/auth/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Two-step sign-in" };
export default async function Page({ searchParams }: { searchParams: Promise<{ add?: string }> }) {
  const user = await getSessionUser(); if (!user) redirect("/login"); if (user.role !== "admin" && user.role !== "super_admin") redirect("/");
  const { data } = await (await createClient()).auth.mfa.getAuthenticatorAssuranceLevel(); const done = data?.currentLevel === "aal2"; const add = (await searchParams).add === "1" && done; if (done && !add) redirect("/admin");
  return <main className="mx-auto max-w-md px-6 py-16"><h1 className="text-3xl font-extrabold">{add ? "Add a second phone" : "Two-step sign-in"}</h1><p className="mt-2 text-ink-muted">Administrators need a code from their phone as well as a password.</p><div className="mt-6"><TwoStep add={add} /></div><form action={signOut} className="mt-8"><Button variant="secondary" size="sm">Sign out</Button></form></main>;
}
