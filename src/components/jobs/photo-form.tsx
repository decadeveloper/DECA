"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { Camera, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { safeFileName } from "@/lib/files";
import { shrinkImage } from "@/lib/shrink-image";
import { createClient } from "@/lib/supabase/client";
import type { FormState } from "@/server/auth/actions";

/** A note with optional photos for one job (or one problem case: pass its id and bucket). Photos go to private storage that only the people involved and DECA can open. */
export function PhotoForm({ bookingId, userId, action, submitLabel, label, placeholder, secondary, bucket = "job-evidence" }: { bucket?: "job-evidence" | "dispute-evidence"; bookingId: string; userId: string; action: (p: FormState, f: FormData) => Promise<FormState>; submitLabel: string; label: string; placeholder: string; secondary?: boolean }) {
  const [state, run, pending] = useActionState(action, {} as FormState); const input = useRef<HTMLInputElement>(null);
  const [photos, setPhotos] = useState<{ path: string; preview: string }[]>([]); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (state.ok) setPhotos([]); }, [state]);
  async function add(list: FileList) {
    setErr(null); setBusy(true); const sb = createClient(); let n = photos.length;
    for (const raw of Array.from(list)) {
      if (n >= 8) { setErr("Add up to 8 photos at a time."); break; }
      const f = await shrinkImage(raw);
      if (!["image/jpeg", "image/png", "image/webp"].includes(f.type) || f.size > 10 * 1024 * 1024) { setErr("Use JPG, PNG or WebP photos up to 10 MB."); continue; }
      const path = `${bookingId}/${userId}/${crypto.randomUUID()}-${safeFileName(f.name, f.type)}`;
      const up = await sb.storage.from(bucket).upload(path, f, { contentType: f.type, upsert: false });
      if (up.error) { setErr("A photo did not upload. Check your connection and try again."); continue; }
      n += 1; setPhotos((p) => [...p, { path, preview: URL.createObjectURL(f) }]);
    }
    setBusy(false);
  }
  return (
    <form action={run} className="space-y-3"><input type="hidden" name="id" value={bookingId} /><input type="hidden" name="photos" value={JSON.stringify(photos.map((p) => p.path))} />
      <label className="block text-sm font-bold">{label}<textarea name="message" maxLength={1000} rows={2} placeholder={placeholder} className="mt-1 w-full rounded-xl border-2 border-line bg-surface px-3 py-2 text-base font-normal" /></label>
      {photos.length > 0 && <ul className="grid grid-cols-4 gap-2 sm:grid-cols-6">{photos.map((p) => <li key={p.path} className="relative">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={p.preview} alt="" className="aspect-square w-full rounded-2xl object-cover" /><button type="button" aria-label="Remove photo" onClick={() => setPhotos((l) => l.filter((x) => x.path !== p.path))} className="absolute right-1 top-1 grid h-7 w-7 place-items-center rounded-full bg-forest-900/80 text-white"><X className="h-4 w-4" aria-hidden="true" /></button></li>)}</ul>}
      {(err || state.error) && <p role="alert" className="text-sm font-semibold text-danger">{err ?? state.error}</p>}{state.notice && <p role="status" className="text-sm font-semibold text-success">{state.notice}</p>}
      <input ref={input} type="file" multiple accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-label="Choose photos" onChange={(e) => { if (e.target.files) void add(e.target.files); e.target.value = ""; }} />
      <div className="flex flex-wrap gap-3"><Button type="submit" variant={secondary ? "secondary" : "primary"} disabled={pending || busy}>{pending ? "Sending…" : submitLabel}</Button><Button type="button" variant="ghost" disabled={busy} onClick={() => input.current?.click()}><Camera className="h-5 w-5" aria-hidden="true" />{busy ? "Uploading…" : "Add photos"}</Button></div>
    </form>
  );
}
