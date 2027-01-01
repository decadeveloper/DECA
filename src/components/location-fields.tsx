"use client";
import { useId } from "react";
import type { LocationOption } from "@/server/discovery/types";
import type { useLocations } from "./use-locations";

const sel = "h-12 w-full rounded-2xl border-2 border-line bg-surface px-3 text-base disabled:opacity-60";
export function LocationFields({ l, states, stateHint, required, any }: { l: ReturnType<typeof useLocations>; states: LocationOption[]; stateHint: string; required?: boolean; any?: boolean }) {
  const id = useId(); const lab = "mb-1 block text-sm font-semibold text-ink-muted";
  return (
    <div className="space-y-3">
      <div><label htmlFor={`${id}s`} className={lab}>State</label><select id={`${id}s`} className={sel} required={required} value={l.stateId} onChange={(e) => void l.pickState(e.target.value)}><option value="">{stateHint}</option>{states.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
      {(l.cities.length > 0 || l.busy === "city") && <div><label htmlFor={`${id}c`} className={lab}>City or local government</label><select id={`${id}c`} className={sel} disabled={l.busy === "city"} value={l.cityId} onChange={(e) => void l.pickCity(e.target.value)}><option value="">{l.busy === "city" ? "Loading…" : any ? "Anywhere in the state" : "Choose city or local government"}</option>{l.cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>}
      {l.areas.length > 0 && <div><label htmlFor={`${id}a`} className={lab}>Area</label><select id={`${id}a`} className={sel} value={l.areaId} onChange={(e) => l.pickArea(e.target.value)}><option value="">{any ? "All areas" : "Choose area (optional)"}</option>{l.areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div>}
      {l.failed && <p role="alert" className="text-sm font-semibold text-danger">We could not load the list. <button type="button" onClick={l.retry} className="underline">Try again</button></p>}
    </div>
  );
}
