"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";

type Step = { kind: "loading" } | { kind: "code"; ids: string[] } | { kind: "setup"; id: string; qr: string; secret: string } | { kind: "broken"; why: string };
/** First visit: link a code app. Later visits: enter the code. The password and code are checked by Supabase, never by this page. */
export function TwoStep({ add }: { add: boolean }) {
  const [step, setStep] = useState<Step>({ kind: "loading" }); const [code, setCode] = useState(""); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const started = useRef(false);
  useEffect(() => { if (started.current) return; started.current = true; void (async () => {
    const mfa = createClient().auth.mfa; const list = await mfa.listFactors(); if (list.error) return setStep({ kind: "broken", why: "We could not reach the sign-in service. Refresh to try again." });
    const ready = list.data.all.filter((f) => f.factor_type === "totp" && f.status === "verified"); if (ready.length && !add) return setStep({ kind: "code", ids: ready.map((f) => f.id) });
    for (const f of list.data.all) if (f.status !== "verified") await mfa.unenroll({ factorId: f.id });      // clear an earlier attempt that was not finished
    const e = await mfa.enroll({ factorType: "totp", friendlyName: `DECA ${new Date().toISOString().slice(0, 16)}`, issuer: "DECA" });
    if (e.error) return setStep({ kind: "broken", why: "Two-step sign-in could not be started. In Supabase, check that Authentication, Multi-Factor has app codes (TOTP) switched on." });
    setStep({ kind: "setup", id: e.data.id, qr: e.data.totp.qr_code, secret: e.data.totp.secret });
  })(); }, [add]);
  async function check(ev: React.FormEvent) {
    ev.preventDefault(); if (step.kind !== "code" && step.kind !== "setup") return; setBusy(true); setErr(null); const mfa = createClient().auth.mfa;
    for (const id of step.kind === "code" ? step.ids : [step.id]) { const r = await mfa.challengeAndVerify({ factorId: id, code: code.replace(/\s/g, "") }); if (!r.error) { window.location.assign("/admin"); return; } if (r.error.status === 429) { setBusy(false); setErr("Too many tries. Wait a minute, then try again."); return; } }
    setBusy(false); setCode(""); setErr("That code is not right. Codes change every 30 seconds, so use the newest one. Also check that your phone sets its time automatically.");
  }
  if (step.kind === "loading") return <p role="status">Loading…</p>; if (step.kind === "broken") return <p role="alert" className="font-semibold text-danger">{step.why}</p>;
  return <form onSubmit={(e) => void check(e)} className="space-y-4">{step.kind === "setup" && <ol className="list-decimal space-y-3 pl-5"><li>Install a code app on your phone, such as Google Authenticator or Microsoft Authenticator.</li><li>In the app, add an account and scan this:{/* eslint-disable-next-line @next/next/no-img-element */}<img src={step.qr} alt="QR code for your code app" width={200} height={200} className="mt-2 rounded-2xl bg-white p-2 ring-1 ring-line" /><details className="mt-2 text-sm"><summary className="cursor-pointer font-bold text-forest underline">Cannot scan it?</summary><p className="mt-1">Type this key into the app instead. Do not share it with anyone.</p><code className="mt-1 block break-all rounded-xl bg-mint-50 p-2">{step.secret}</code></details></li><li>Enter the 6 digits the app shows.</li></ol>}
    <label className="block text-sm font-bold">6-digit code<input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required autoFocus={step.kind === "code"} className="mt-1 h-14 w-full rounded-xl border-2 border-line bg-surface px-4 text-center text-2xl tracking-[0.3em]" /></label>{err && <p role="alert" className="text-sm font-semibold text-danger">{err}</p>}<Button type="submit" className="w-full" disabled={busy}>{busy ? "Checking…" : "Continue"}</Button></form>;
}
