"use client";
import { useRef } from "react";
import { useRouter } from "next/navigation";
import { MapPin } from "lucide-react";
import { LocationFields } from "@/components/location-fields";
import { useLocations } from "@/components/use-locations";
import { Button } from "@/components/ui/button";
import { LOCATION_COOKIE, type SelectedLocation } from "@/lib/cookie-state";
import type { LocationOption } from "@/server/discovery/types";

type Props = { states: LocationOption[]; current: SelectedLocation | null; variant: "header" | "field" };
export function LocationPicker({ states, current, variant }: Props) {
  const router = useRouter(); const dialog = useRef<HTMLDialogElement>(null); const l = useLocations(states);
  function apply() {
    if (!l.value) return;
    document.cookie = `${LOCATION_COOKIE}=${encodeURIComponent(JSON.stringify({ id: l.value, label: (l.label || "Selected area").slice(0, 80) }))}; path=/; max-age=31536000; SameSite=Lax`;
    dialog.current?.close(); router.refresh();
  }
  function clear() { document.cookie = `${LOCATION_COOKIE}=; path=/; max-age=0`; l.clear(); dialog.current?.close(); router.refresh(); }
  const fields = <LocationFields l={l} states={states} any stateHint={current && !l.stateId ? `Keep: ${current.label}` : "Any state"} />;
  if (variant === "field") return <div><input type="hidden" name="l" value={l.value || (current?.id ?? "")} />{fields}{current && <a href="/explore?l=" className="mt-2 inline-flex h-10 items-center text-sm font-bold text-forest underline">Search everywhere</a>}</div>;
  return (
    <>
      <button type="button" onClick={() => dialog.current?.showModal()} className="inline-flex h-10 min-w-0 items-center gap-1.5 rounded-control bg-mint-100 px-3 text-sm font-bold text-forest" aria-haspopup="dialog">
        <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" /><span className="max-w-[3rem] truncate min-[360px]:max-w-[4.5rem] min-[420px]:max-w-[9rem]">{current?.label ?? "Location"}</span>
      </button>
      <dialog ref={dialog} className="w-[min(92vw,26rem)] rounded-sheet p-6 backdrop:bg-black/40" aria-label="Choose your location">
        <h2 className="text-xl font-extrabold">Where do you need help?</h2>
        <p className="mb-4 mt-1 text-sm text-ink-muted">We will show professionals who serve this place.</p>
        {fields}
        <div className="mt-6 flex gap-3"><Button onClick={apply} disabled={!l.value || l.busy !== ""} className="flex-1">Use this location</Button>{current && <Button variant="secondary" onClick={clear}>Clear</Button>}</div>
        <button type="button" onClick={() => dialog.current?.close()} className="mt-3 h-11 w-full text-sm font-bold text-ink-muted">Cancel</button>
      </dialog>
    </>
  );
}
