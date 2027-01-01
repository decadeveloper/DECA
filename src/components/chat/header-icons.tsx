import { getUnreadCounts } from "@/server/chat/queries";
import { UnreadLinks } from "./unread-links";

/** Messages and notifications, with the number waiting. */
export async function HeaderIcons({ base }: { base: "/account" | "/workspace" }) {
  return <UnreadLinks base={base} initial={await getUnreadCounts().catch(() => ({ messages: 0, notifications: 0 }))} />;
}
