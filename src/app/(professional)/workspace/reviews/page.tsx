import { Notice } from "@/components/marketplace/notice";
import { ActionForm } from "@/components/onboarding/action-form";
import { PageHeader, when } from "@/components/workspace/ui";
import { reportReview } from "@/server/cases/actions";
import { replyToReview } from "@/server/jobs/actions";
import { listReviews, requireProfessional } from "@/server/workspace/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reviews" };
export default async function Page() {
  const { professionalId } = await requireProfessional(); const rows = await listReviews(professionalId).catch(() => null);
  if (!rows) return <Notice title="We could not load reviews">Please try again in a moment.</Notice>;
  return (
    <div><PageHeader title="Reviews" sub="Only customers whose job was completed on DECA can review you. You can reply once to each review, and everyone can see it." />
      {rows.length === 0 ? <Notice title="No reviews yet">When a customer confirms a job is complete, they can rate it.</Notice> : <ul className="space-y-4">{rows.map((r) => (
        <li key={r.id} className="rounded-card bg-surface p-5 shadow-soft"><p className="text-xl text-warning" role="img" aria-label={`${r.rating_overall} out of 5`}>{"★".repeat(r.rating_overall)}<span className="text-line">{"★".repeat(5 - r.rating_overall)}</span></p><p className="text-sm text-ink-muted">{r.customerName} · {r.job} · {when(r.created_at)}</p>{r.body && <p className="mt-2 whitespace-pre-line">{r.body}</p>}
          {r.reply ? <p className="mt-3 rounded-2xl bg-mint-50 p-3 text-sm"><b>Your reply:</b> {r.reply}</p> : <details className="mt-2"><summary className="flex h-11 cursor-pointer items-center text-sm font-bold text-forest underline">Reply</summary><ActionForm action={replyToReview} submitLabel="Publish reply" className="mt-1 space-y-3"><input type="hidden" name="id" value={r.id} /><label className="block text-sm font-bold">Your reply<textarea name="body" required maxLength={1000} rows={3} className="mt-1 w-full rounded-xl border-2 border-line bg-surface px-3 py-2 text-base font-normal" /></label></ActionForm></details>}
          <details><summary className="flex h-11 cursor-pointer items-center text-sm font-bold text-ink-muted underline">Report this review</summary><ActionForm action={reportReview} submitLabel="Send to DECA" secondary className="mt-1 space-y-3"><input type="hidden" name="id" value={r.id} /><label className="block text-sm font-bold">What is wrong with it?<input name="reason" required minLength={5} maxLength={500} className="mt-1 h-12 w-full rounded-xl border-2 border-line bg-surface px-3 text-base font-normal" /></label></ActionForm></details>
        </li>))}</ul>}
    </div>
  );
}
