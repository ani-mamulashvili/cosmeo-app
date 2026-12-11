// The list of chats: the inbox page on phones and tablets, and the sidebar of
// the computer messenger (P27, `compact`). One list, so both show the same
// rows: the other person, the item and its status (P24), your own last
// message with "You:" (P23), unread count and the item's photo.
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { MessageCircle, Camera } from "lucide-react";
import { Link } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import { useTranslation } from "react-i18next";
import { formatInboxTime } from "@/lib/dates";
import { memberName } from "@/lib/memberName";
import { getThumbUrl } from "@/lib/imageUtils";
import { ItemStateChip } from "./ChatItem";

// Chats matching the search box (the other person, the item or the last message).
export function filterConversations(list, search, t) {
  const q = search.trim().toLowerCase();
  if (!q) return list;
  return list.filter((c) =>
    memberName(c.other_username, t).toLowerCase().includes(q) ||
    (c.listing_title || "").toLowerCase().includes(q) ||
    (c.last_message || "").toLowerCase().includes(q)
  );
}

export function ConversationList({ items, loading, search = "", activeId = null, compact = false }) {
  const { t, i18n } = useTranslation();
  const formatTime = (ts) => formatInboxTime(ts, i18n.language);

  if (loading) {
    return Array.from({ length: 4 }).map((_, i) => (
      <div key={i} className={`${compact ? "h-20 rounded-2xl" : "h-24 rounded-3xl"} w-full bg-muted animate-pulse`} />
    ));
  }

  if (items.length === 0) {
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className={`flex flex-col items-center justify-center text-center ${compact ? "px-4 py-16" : "py-24"}`}
      >
        <div className="h-20 w-20 bg-primary/10 rounded-full flex items-center justify-center mb-4">
          <MessageCircle className="h-9 w-9 text-primary" />
        </div>
        <p className="font-extrabold text-foreground text-xl mb-2">
          {search ? t("noResults") : t("noMessages").split(".")[0]}
        </p>
        <p className="text-sm text-muted-foreground max-w-[220px]">
          {search ? t("tryDifferentSearch") : t("noMessages").split(". ").slice(1).join(". ")}
        </p>
        {!search && (
          <Link href="/browse">
            <button className="mt-5 px-6 py-3 rounded-2xl btn-lavender font-bold text-sm hover:opacity-90 transition-opacity">
              {t("msg_browse")}
            </button>
          </Link>
        )}
      </motion.div>
    );
  }

  return (
    <AnimatePresence mode="popLayout">
      {items.map((chat, i) => {
        const active = activeId != null && String(chat.id) === String(activeId);
        return (
          <motion.div
            key={chat.id}
            initial={{ opacity: 0, y: compact ? 0 : 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, x: -20 }}
            transition={{ delay: compact ? 0 : i * 0.04 }}
          >
            <Link href={`/chat/${chat.id}`} aria-current={active ? "page" : undefined}>
              <div className={compact
                ? `flex items-center gap-3 rounded-2xl px-3 py-3 cursor-pointer transition-colors ${active ? "bg-primary/10" : "hover:bg-muted"}`
                : "flex items-center gap-4 p-4 bg-card rounded-3xl card-shadow hover:-translate-y-0.5 transition-transform cursor-pointer group active:scale-[0.985]"}>

                {/* Avatar with unread dot */}
                <div className="relative shrink-0">
                  <Avatar className={`${compact ? "h-12 w-12" : "h-16 w-16"} border-2 border-primary/15 shadow-sm`}>
                    <AvatarImage src={chat.other_avatar} />
                    <AvatarFallback className={`bg-primary/10 text-primary font-black ${compact ? "text-base" : "text-lg"}`}>
                      {memberName(chat.other_username, t).slice(0, 2).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  {chat.unread_count > 0 && (
                    <div className="absolute -top-0.5 -right-0.5 h-5 w-5 rounded-full bg-primary border-2 border-card flex items-center justify-center">
                      <span className="text-[9px] font-black text-primary-foreground">{chat.unread_count}</span>
                    </div>
                  )}
                </div>

                {/* Text */}
                <div className="flex-1 min-w-0">
                  <div className="flex justify-between items-start mb-1">
                    <h3 className={`font-extrabold text-foreground truncate ${compact ? "text-sm" : "text-base"}`}>
                      {memberName(chat.other_username, t)}
                    </h3>
                    <span className="text-[11px] font-bold text-muted-foreground shrink-0 ml-2">
                      {formatTime(chat.last_message_at)}
                    </span>
                  </div>
                  {chat.listing_title && (
                    <div className="mb-1 flex min-w-0 items-center gap-1.5">
                      <p className="min-w-0 truncate text-[11px] font-bold text-primary">{chat.listing_title}</p>
                      <ItemStateChip state={chat.listing_state} testId="inbox-item-state" />
                    </div>
                  )}
                  {/* One line: your own last message starts with "You:" (P23;
                      without it your "Yes, it is!" looked like the other
                      person's words). The prefix never shrinks; the message
                      is its own one-line, "…"-cut part, as before. */}
                  <p data-testid="inbox-preview" className={`flex min-w-0 text-sm ${chat.unread_count ? "text-foreground font-bold" : "text-muted-foreground font-medium"}`}>
                    {chat.last_message_mine && <span className="mr-1 shrink-0 font-bold text-foreground/80">{t("msg_you_prefix")} </span>}
                    <span className="min-w-0 truncate">
                      {chat.last_message_is_photo ? (
                        <span className="inline-flex items-center gap-1"><Camera className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{t("msg_photo_preview")}</span>
                      ) : (chat.last_message || t("msg_none_yet"))}
                    </span>
                  </p>
                </div>

                {/* The item's photo, so you know the chat at a glance (P24). */}
                {chat.listing_image && (
                  <img
                    data-testid="inbox-item-photo"
                    src={getThumbUrl(chat.listing_image)}
                    alt=""
                    className={`${compact ? "h-11 w-11 rounded-xl" : "h-14 w-14 rounded-2xl"} shrink-0 object-cover bg-muted`}
                  />
                )}

              </div>
            </Link>
          </motion.div>
        );
      })}
    </AnimatePresence>
  );
}
