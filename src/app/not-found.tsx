import Link from "next/link";
export const metadata = { title: "Page not found" };
export default function NotFound() {
  return <main className="mx-auto max-w-md px-6 py-24 text-center"><h1 className="text-3xl font-extrabold">We could not find that page</h1><p className="mt-2 text-ink-muted">It may have moved, or you may not have access to it.</p><div className="mt-6 flex justify-center gap-3"><Link href="/" className="inline-flex h-12 items-center rounded-control bg-forest px-6 font-bold text-white">Home</Link><Link href="/explore" className="inline-flex h-12 items-center rounded-control px-6 font-bold text-forest ring-2 ring-inset ring-forest">Find a professional</Link></div></main>;
}
