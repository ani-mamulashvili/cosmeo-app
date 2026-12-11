// Computers (1024 px and wider): a desktop messenger (P27). The chats sit in a
// sidebar on the left and the open chat (or "choose a chat") on the right, so
// switching chats doesn't go back to the inbox. Tablets and phones keep the
// inbox and the chat as separate pages.
//
// Both sit in the site's wide column (page-col-wide), the same as the
// catalog, so the desktop alignment rule (C8, C20) still holds: one page
// header, lined up with the content, below the top menu.
import { useEffect, useState } from "react";
import { Search, MessageCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { ConversationList, filterConversations } from "./ConversationList";

export const WIDE_MESSENGER_QUERY = "(min-width: 1024px)";
const SIDEBAR_REFRESH_MS = 10000;
const CHANGED_EVENT = "kosmeo:conversationsChanged";

// Is the screen wide enough for the two-panel messenger?
export function useWideMessenger() {
  const query = () => typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia(WIDE_MESSENGER_QUERY).matches;
  const [wide, setWide] = useState(query);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return undefined;
    const mq = window.matchMedia(WIDE_MESSENGER_QUERY);
    const update = () => setWide(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return Boolean(wide);
}

// Tell an open sidebar that a chat changed (a message sent or read, an item
// marked sold), so its rows and unread counts follow at once.
export function conversationsChanged() {
  window.dispatchEvent(new Event(CHANGED_EVENT));
}

// pageHeader: the sidebar's title is the page header (on /messages, where no
// chat is open); in a chat, the chat's own header is.
export function MessengerLayout({ activeId = null, pageHeader = false, children }) {
  const { t } = useTranslation();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  useEffect(() => {
    let alive = true;
    async function load() {
      if (document.visibilityState !== "visible") return;
      try {
        const data = await api.messages.conversations();
        if (alive) setItems(data || []);
      } catch {
        // A missed refresh is fine; the next one catches up.
      } finally {
        if (alive) setLoading(false);
      }
    }
    load();
    const timer = setInterval(load, SIDEBAR_REFRESH_MS);
    window.addEventListener(CHANGED_EVENT, load);
    document.addEventListener("visibilitychange", load);
    return () => {
      alive = false;
      clearInterval(timer);
      window.removeEventListener(CHANGED_EVENT, load);
      document.removeEventListener("visibilitychange", load);
    };
  }, []);

  const Title = pageHeader ? "h1" : "h2";
  return (
    <div className="page-col-wide flex h-[calc(100dvh-4rem)] gap-4 py-4">
      <aside data-testid="messenger-sidebar" className="flex w-[340px] shrink-0 flex-col overflow-hidden rounded-3xl bg-card card-shadow">
        <div className="border-b border-border/40 px-4 pb-3 pt-4" {...(pageHeader ? { "data-page-header": "" } : {})}>
          <Title className="type-heading mb-3 text-foreground">{t("msg_inbox")}</Title>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-primary" />
            <Input
              placeholder={t("msg_search")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-11 rounded-2xl border-none bg-muted pl-10 text-sm font-medium placeholder:text-muted-foreground"
            />
          </div>
        </div>
        <div className="flex-1 space-y-1 overflow-y-auto p-2">
          <ConversationList items={filterConversations(items, search, t)} loading={loading} search={search} activeId={activeId} compact />
        </div>
      </aside>
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-3xl bg-card card-shadow">
        {children}
      </section>
    </div>
  );
}

// The right side on /messages: no chat opens by itself, because opening one
// marks its messages read.
export function MessengerEmpty() {
  const { t } = useTranslation();
  return (
    <div data-testid="messenger-empty" className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <div className="flex h-20 w-20 items-center justify-center rounded-full bg-primary/10">
        <MessageCircle className="h-9 w-9 text-primary" />
      </div>
      <p className="text-lg font-extrabold text-foreground">{t("msg_choose_chat")}</p>
      <p className="max-w-xs text-sm text-muted-foreground">{t("msg_choose_chat_body")}</p>
    </div>
  );
}
