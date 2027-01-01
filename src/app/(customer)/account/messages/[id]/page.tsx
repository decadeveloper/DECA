import { ChatPage } from "@/components/chat/chat-page";
import { requireCustomer } from "@/server/customer/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Chat" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <ChatPage userId={(await requireCustomer()).id} base="/account/messages" id={(await params).id} />; }
