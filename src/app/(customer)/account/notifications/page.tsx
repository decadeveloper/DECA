import { Notifications } from "@/components/chat/notifications";
import { requireCustomer } from "@/server/customer/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Notifications" };
export default async function Page() { return <Notifications userId={(await requireCustomer()).id} base="/account" />; }
