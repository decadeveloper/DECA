"use client";
import { Button } from "@/components/ui/button";
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <main className="mx-auto max-w-md px-6 py-24 text-center"><h1 className="text-3xl font-extrabold">Something went wrong</h1><p className="mt-2 text-ink-muted">Nothing you entered was sent twice. Please try again.</p><div className="mt-6 flex justify-center gap-3"><Button type="button" onClick={reset}>Try again</Button><a href="/" className="inline-flex h-12 items-center rounded-control px-6 font-bold text-forest ring-2 ring-inset ring-forest">Home</a></div>{error.digest && <p className="mt-6 text-xs text-ink-muted">If it keeps happening, send this code to support@getdeca.com.ng: {error.digest}</p>}</main>;
}
