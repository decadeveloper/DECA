import { ChatPage } from "@/components/chat/chat-page";
import { requireProfessional } from "@/server/workspace/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Chat" };
export default async function Page({ params }: { params: Promise<{ id: string }> }) { return <ChatPage userId={(await requireProfessional()).user.id} base="/workspace/messages" id={(await params).id} />; }
