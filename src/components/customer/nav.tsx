"use client";
import Link from "next/link";
import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { CUSTOMER_NAV, isActiveCustomerNav } from "@/lib/customer";
import { cn } from "@/lib/utils";

/** Plain top tabs. There is no fixed bar at the bottom of the screen. */
export function CustomerNav() {
  const path = usePathname(); const row = useRef<HTMLUListElement>(null);
  useEffect(() => { const el = row.current, on = el?.querySelector<HTMLElement>('[aria-current]'); if (el?.parentElement && on) el.parentElement.scrollLeft = on.offsetLeft - 80; }, [path]);   // keep the open tab in view on phones
  return (
    <nav aria-label="Account" className="relative -mx-4 overflow-x-auto px-4 pb-1">
      <ul ref={row} className="flex gap-2">{CUSTOMER_NAV.map((n) => <li key={n.key}><Link href={n.href} aria-current={isActiveCustomerNav(path, n.href) ? "page" : undefined} className={cn("flex h-11 items-center whitespace-nowrap rounded-control px-5 text-sm font-bold", isActiveCustomerNav(path, n.href) ? "bg-forest text-white" : "bg-surface text-forest ring-1 ring-line hover:bg-mint-100")}>{n.label}</Link></li>)}</ul>
    </nav>
  );
}
