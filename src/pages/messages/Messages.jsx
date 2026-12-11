import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Search, MessageCircle, Camera } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Link } from "wouter";
import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { api } from "@/lib/api";
import { useTranslation } from "react-i18next";
import HeaderControls from "@/components/HeaderControls";
import { formatInboxTime } from "@/lib/dates";
import { memberName } from "@/lib/memberName";
import { getThumbUrl } from "@/lib/imageUtils";
import { ItemStateChip } from "./ChatItem";

export default function Messages() {
  const { t, i18n } = useTranslation();
  const [conversations, setConversations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  useEffect(() => {
    async function fetchConversations() {
      try {
        const data = await api.messages.conversations();
        setConversations(data || []);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    fetchConversations();
  }, []);

  const filtered = conversations.filter((c) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      memberName(c.other_username, t).toLowerCase().includes(q) ||
      (c.listing_title || "").toLowerCase().includes(q) ||
      (c.last_message || "").toLowerCase().includes(q)
    );
  });

  const formatTime = (ts) => formatInboxTime(ts, i18n.language);

  return (
    <div className="flex flex-col h-full bg-background">

      {/* Sticky Header */}
      <div className="page-header" data-page-header>
        <div className="page-col-narrow">
          <div className="flex items-center justify-between gap-2 mb-5">
            <h1 className="type-title text-foreground min-w-0 truncate max-[339px]:text-lg">{t("msg_inbox")}</h1>
            <HeaderControls />
          </div>
          <div className="relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-primary pointer-events-none" />
            <Input
              placeholder={t("msg_search")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-12 bg-muted border-none h-14 rounded-2xl text-base font-medium placeholder:text-muted-foreground"
            />
          </div>
        </div>
      </div>

      {/* List */}
      <div className="flex-1 p-4 pt-6 space-y-3 page-col-narrow">
        {loading ? (
          Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 w-full bg-muted rounded-3xl animate-pulse" />
          ))
        ) : filtered.length === 0 ? (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="flex flex-col items-center justify-center py-24 text-center"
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
        ) : (
          <AnimatePresence mode="popLayout">
            {filtered.map((chat, i) => (
              <motion.div
                key={chat.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: -20 }}
                transition={{ delay: i * 0.04 }}
              >
                <Link href={`/chat/${chat.id}`}>
                  <div className="flex items-center gap-4 p-4 bg-card rounded-3xl card-shadow hover:-translate-y-0.5 transition-transform cursor-pointer group active:scale-[0.985]">

                    {/* Avatar with unread dot */}
                    <div className="relative shrink-0">
                      <Avatar className="h-16 w-16 border-2 border-primary/15 shadow-sm">
                        <AvatarImage src={chat.other_avatar} />
                        <AvatarFallback className="bg-primary/10 text-primary font-black text-lg">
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
                        <h3 className={`font-extrabold text-foreground text-base truncate ${chat.unread_count ? "text-foreground" : ""}`}>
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
                        className="h-14 w-14 shrink-0 rounded-2xl object-cover bg-muted"
                      />
                    )}

                  </div>
                </Link>
              </motion.div>
            ))}
          </AnimatePresence>
        )}
      </div>
    </div>
  );
}
