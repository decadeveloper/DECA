import { Notifications } from "@/components/chat/notifications";
import { requireProfessional } from "@/server/workspace/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Notifications" };
export default async function Page() { return <Notifications userId={(await requireProfessional()).user.id} base="/workspace" />; }
