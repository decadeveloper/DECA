import { ChatPage } from "@/components/chat/chat-page";
import { requireCustomer } from "@/server/customer/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Messages" };
export default async function Page() { return <ChatPage userId={(await requireCustomer()).id} base="/account/messages" />; }
