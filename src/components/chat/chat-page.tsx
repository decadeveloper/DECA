import { notFound } from "next/navigation";
import { MessagesSquare } from "lucide-react";
import { Notice } from "@/components/marketplace/notice";
import { getChat, getInbox } from "@/server/chat/queries";
import { Inbox } from "./inbox";
import { Thread } from "./thread";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Phone: the list, or one chat filling the screen. Computer: the list and the chat side by side. */
export async function ChatPage({ userId, base, id }: { userId: string; base: "/account/messages" | "/workspace/messages"; id?: string }) {
  if (id && !UUID.test(id)) notFound();
  const data = await Promise.all([getInbox(), id ? getChat(id) : Promise.resolve(undefined)]).catch(() => null);
  if (!data) return <Notice title="We could not load your messages" action={{ href: id ? `${base}/${id}` : base, label: "Try again" }}>Please try again in a moment.</Notice>;
  const [rows, chat] = data; if (chat === null) notFound();
  const now = new Date().toISOString();
  return (
    <div className="lg:grid lg:h-[calc(100dvh-11.5rem)] lg:min-h-[32rem] lg:grid-cols-[20rem_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden lg:rounded-card lg:bg-surface lg:shadow-soft">
      <div className={`${id ? "hidden lg:flex" : "flex"} min-h-0 flex-col lg:border-r lg:border-line`}>
        <h1 className="pb-4 text-3xl font-extrabold lg:border-b lg:border-line lg:px-4 lg:py-4 lg:text-xl">Messages</h1>
        <div className="min-h-0 flex-1 overflow-y-auto rounded-card bg-surface shadow-soft lg:rounded-none lg:shadow-none"><Inbox initial={rows} base={base} activeId={id} now={now} userId={userId} /></div>
      </div>
      {chat ? <Thread key={chat.header.id} initialHeader={chat.header} initialMessages={chat.messages} userId={userId} base={base} now={now} />
        : <div className="hidden place-content-center justify-items-center gap-3 bg-canvas text-ink-muted lg:grid"><MessagesSquare className="h-10 w-10" aria-hidden="true" /><p>Choose a chat to read and reply.</p></div>}
    </div>
  );
}
