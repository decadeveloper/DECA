import { ChatPage } from "@/components/chat/chat-page";
import { requireProfessional } from "@/server/workspace/queries";

export const dynamic = "force-dynamic";
export const metadata = { title: "Messages" };
export default async function Page() { return <ChatPage userId={(await requireProfessional()).user.id} base="/workspace/messages" />; }
