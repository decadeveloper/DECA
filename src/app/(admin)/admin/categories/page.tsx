import Link from "next/link";
import { CategoryFields, RequirementForm } from "@/components/admin/catalogue";
import { Card, More, Title } from "@/components/admin/parts";
import { CategoryIcon } from "@/components/marketplace/category-icon";
import { Notice } from "@/components/marketplace/notice";
import { ActionForm } from "@/components/onboarding/action-form";
import { Badge } from "@/components/ui/badge";
import { getCatalogue } from "@/server/admin/console";
import { saveCategory } from "@/server/admin/console-actions";
import { requireRole } from "@/server/auth/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Categories" };
export default async function Page() {
  await requireRole(["admin", "super_admin"]); const d = await getCatalogue().catch(() => null); if (!d) return <Notice title="We could not load categories">Please try again in a moment.</Notice>; const all = d.requirements.filter((r) => !r.category_id);
  return <div className="space-y-6"><Title sub="What customers can look for, and the documents professionals must give.">Categories</Title>
    <Card id="ca" title="Service categories"><ul className="divide-y divide-line">{d.categories.map((c) => { const s = d.subs.filter((x) => x.category_id === c.id).length, r = d.requirements.filter((x) => x.category_id === c.id && x.is_active).length; return <li key={c.id}><Link href={`/admin/categories/${c.id}`} className="flex items-center gap-3 py-3 hover:text-forest"><CategoryIcon name={c.icon} className="h-6 w-6 shrink-0 text-forest" /><span className="min-w-0 flex-1"><b className="block truncate">{c.name}</b><span className="text-sm text-ink-muted">{s} {s === 1 ? "subcategory" : "subcategories"}{r ? ` · ${r} extra ${r === 1 ? "document" : "documents"}` : ""}</span></span>{!c.is_active && <Badge tone="danger">Hidden</Badge>}</Link></li>; })}</ul><More label="Add a category"><ActionForm action={saveCategory} submitLabel="Add category" className="max-w-xl space-y-3"><CategoryFields /></ActionForm></More></Card>
    <Card id="do" title="Documents every professional gives"><ul className="divide-y divide-line">{all.map((r) => <li key={r.id} className="py-3"><RequirementForm r={r} /></li>)}</ul><More label="Add a document"><RequirementForm /></More></Card></div>;
}
