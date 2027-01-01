"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { ADMIN_NAV, isActiveAdminNav, type Queue } from "@/lib/admin";
import { cn } from "@/lib/utils";

/** Sidebar on a computer, scrolling tabs on a phone. Numbers show work that is waiting. */
export function AdminNav({ queue }: { queue: Queue | null }) {
  const path = usePathname(); const row = useRef<HTMLElement>(null);
  useEffect(() => { const el = row.current, on = el?.querySelector<HTMLElement>("[aria-current]"); if (el && on) el.scrollLeft = on.offsetLeft - 60; }, [path]);
  return (
    <nav ref={row} aria-label="Administration" className="relative -mx-4 overflow-x-auto px-4 lg:mx-0 lg:overflow-visible lg:px-0"><ul className="flex gap-2 pb-1 lg:block lg:space-y-1">{ADMIN_NAV.map((n) => {
      const on = isActiveAdminNav(path, n.href); const c = "queue" in n && queue ? queue[n.queue] : 0;
      return <li key={n.href}><Link href={n.href} aria-current={on ? "page" : undefined} className={cn("flex h-11 items-center justify-between gap-3 whitespace-nowrap rounded-2xl px-4 text-sm font-bold", on ? "bg-forest text-white" : "bg-surface text-ink hover:bg-mint-100 lg:bg-transparent")}>{n.label}{c > 0 && <span className="grid h-6 min-w-6 place-items-center rounded-full bg-danger px-1.5 text-xs text-white" aria-label={`${c} waiting`}>{c}</span>}</Link></li>; })}</ul></nav>
  );
}
