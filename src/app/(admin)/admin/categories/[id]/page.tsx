import Link from "next/link";
import { notFound } from "next/navigation";
import { CategoryFields, RequirementForm, Tick } from "@/components/admin/catalogue";
import { Card, Hide, Id, inp, More, Title } from "@/components/admin/parts";
import { ActionForm } from "@/components/onboarding/action-form";
import { getCatalogue } from "@/server/admin/console";
import { saveCategory, saveSubcategory } from "@/server/admin/console-actions";
import { requireRole } from "@/server/auth/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Category" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireRole(["admin", "super_admin"]); const { id } = await params; const d = await getCatalogue(); const c = d.categories.find((x) => x.id === id); if (!c) notFound(); const subs = d.subs.filter((s) => s.category_id === id), reqs = d.requirements.filter((r) => r.category_id === id);
  return <div className="space-y-6"><Link href="/admin/categories" className="inline-flex h-11 items-center text-sm font-bold text-forest">Back to categories</Link><Title>{c.name}</Title>
    <Card id="ed" title="Details"><ActionForm action={saveCategory} submitLabel="Save" className="max-w-xl space-y-3"><Id v={id} /><CategoryFields c={c} /><Tick name="active" label="Show this category to customers and professionals" on={c.is_active} /></ActionForm></Card>
    <Card id="su" title="Subcategories">{subs.length === 0 && <p className="text-ink-muted">None yet.</p>}<ul className="divide-y divide-line">{subs.map((s) => <li key={s.id} className="py-1"><More label={`${s.name}${s.is_active ? "" : " (hidden)"}`}><ActionForm action={saveSubcategory} submitLabel="Save" secondary className="max-w-xl space-y-3 pb-3"><Id v={s.id} /><label className="block text-sm font-bold">Name<input name="name" required minLength={2} maxLength={60} defaultValue={s.name} className={inp} /></label><Tick name="active" label="Show" on={s.is_active} /></ActionForm></More></li>)}</ul><More label="Add a subcategory"><ActionForm action={saveSubcategory} submitLabel="Add" className="max-w-xl space-y-3"><Hide name="category" v={id} /><label className="block text-sm font-bold">Name<input name="name" required minLength={2} maxLength={60} className={inp} /></label></ActionForm></More></Card>
    <Card id="rq" title="Extra documents for this category"><p className="text-sm text-ink-muted">On top of the ones every professional gives.</p><ul className="divide-y divide-line">{reqs.map((r) => <li key={r.id} className="py-3"><RequirementForm r={r} /></li>)}</ul><More label="Add a document"><RequirementForm category={id} /></More></Card></div>;
}
