import { Tabs, Title } from "@/components/admin/parts";
import { CaseRows } from "@/components/admin/rows";
import { Notice } from "@/components/marketplace/notice";
import { listCases } from "@/server/admin/console";
import { requireRole } from "@/server/auth/session";

export const dynamic = "force-dynamic";
export const metadata = { title: "Problems" };
const VIEWS = [{ key: "open", label: "Open" }, { key: "closed", label: "Decided" }] as const;
export default async function Page({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  await requireRole(["admin", "super_admin"]); const view = (await searchParams).show === "closed" ? "closed" : "open"; const rows = await listCases(view).catch((e) => { console.error(e); return null; });
  return <div className="space-y-5"><Title sub="Problems customers reported on a booking, oldest first. The booking is on hold until you decide.">Problems</Title><Tabs items={VIEWS} current={view} href={(k) => `/admin/cases?show=${k}`} />{!rows ? <Notice title="We could not load problems">Please try again in a moment.</Notice> : rows.length === 0 ? <Notice title={view === "open" ? "No open problems" : "Nothing decided yet"} /> : <CaseRows rows={rows} />}</div>;
}
