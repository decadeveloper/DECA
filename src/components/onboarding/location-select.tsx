"use client";
import { LocationFields } from "@/components/location-fields";
import { useLocations } from "@/components/use-locations";
import type { LocationOption } from "@/server/discovery/types";

/** State, then city or LGA, then area. Submits the most specific choice under `name`. */
export function LocationSelect({ states, name, label = "Location", required, initialId, initialLabel }: { states: LocationOption[]; name: string; label?: string; required?: boolean; initialId?: string | null; initialLabel?: string | null }) {
  const l = useLocations(states);
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-bold">{label}{required && <span aria-hidden="true"> *</span>}</legend>
      <input type="hidden" name={name} value={l.value || (initialId ?? "")} />
      {initialId && !l.stateId && initialLabel && <p className="mb-3 text-sm text-ink-muted">Current: <b className="text-ink">{initialLabel}</b>. Choose below to change it.</p>}
      <LocationFields l={l} states={states} required={required && !initialId} stateHint={initialId && !l.stateId ? "Change state" : "Choose state"} />
    </fieldset>
  );
}
