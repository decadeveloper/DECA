"use client";
import { useRef, useState } from "react";
import type { LocationOption } from "@/server/discovery/types";

/** State, then city or LGA, then area. Choosing a new state clears the two below it. */
export function useLocations(states: LocationOption[]) {
  const [stateId, setStateId] = useState(""); const [cityId, setCityId] = useState(""); const [areaId, setAreaId] = useState("");
  const [cities, setCities] = useState<LocationOption[]>([]); const [areas, setAreas] = useState<LocationOption[]>([]);
  const [busy, setBusy] = useState<"" | "city" | "area">(""); const [failed, setFailed] = useState(false); const turn = useRef(0);
  async function children(parent: string): Promise<LocationOption[] | null> {
    try { const r = await fetch(`/api/locations?parent=${parent}&v=2`); return r.ok ? ((await r.json()) as { locations: LocationOption[] }).locations : null; } catch { return null; }
  }
  async function pickState(id: string) {
    const t = ++turn.current; setStateId(id); setCityId(""); setAreaId(""); setCities([]); setAreas([]); setFailed(false); setBusy(id ? "city" : "");
    if (!id) return;
    const list = await children(id); if (t !== turn.current) return;      // a newer choice was made while this one loaded
    setBusy(""); if (list) setCities(list); else setFailed(true);
  }
  async function pickCity(id: string) {
    const t = ++turn.current; setCityId(id); setAreaId(""); setAreas([]); setFailed(false); setBusy(id ? "area" : "");
    if (!id) return;
    const list = await children(id); if (t !== turn.current) return;
    setBusy(""); if (list) setAreas(list); else setFailed(true);
  }
  const name = (list: LocationOption[], id: string) => list.find((l) => l.id === id)?.name;
  return { stateId, cityId, areaId, cities, areas, busy, failed, pickState, pickCity, pickArea: setAreaId, clear: () => void pickState(""), retry: () => void (cityId ? pickCity(cityId) : pickState(stateId)),
    value: areaId || cityId || stateId, label: [name(areas, areaId), name(cities, cityId), name(states, stateId)].filter(Boolean).slice(0, 2).join(", ") };
}
