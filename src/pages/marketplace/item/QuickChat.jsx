// Item page: the quick chat with the seller, sliding up from the bottom. The
// first message starts the conversation; later ones continue it.
import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Loader2, Send, Camera } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import VerifiedBadge from "@/components/VerifiedBadge";
import AccountTypeBadge from "@/components/AccountTypeBadge";
import { api } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/useToast";
import { findBuyerConversation, appendNewMessages } from "@/lib/chatMessages";

export function QuickChat({ listing, open, onClose }) {
  const { t } = useTranslation();
  useEscapeKey(open, onClose);
  const { user } = useAuth();
  const { toast } = useToast();
  const [messageText, setMessageText] = useState("");
  const [sending, setSending] = useState(false);
  const [convId, setConvId] = useState(null);
  const [chatMessages, setChatMessages] = useState([]);
  const [chatLoading, setChatLoading] = useState(false);
  const chatEndRef = useRef(null);
  const inputRef = useRef(null);
  const sellerInitial = listing.seller_username ? listing.seller_username.slice(0, 2).toUpperCase() : "U";

  const loadMessages = async (id) => {
    try {
      setChatLoading(true);
      const msgs = await api.messages.getMessages(id);
      setChatMessages(msgs || []);
    } catch (e) {
      console.error(e);
    } finally {
      setChatLoading(false);
    }
  };

  // Opening the chat again refreshes a conversation that was already started.
  // The first time, an earlier conversation about this item (e.g. from another
  // visit) is looked up and shown, so the buyer continues it instead of seeing
  // an empty "say hi" screen. Looked up once; sending works either way (the
  // server reuses the buyer's conversation for a listing).
  const lookedUp = useRef(false);
  useEffect(() => {
    if (!open) return;
    if (convId) { loadMessages(convId); return; }
    if (lookedUp.current || !user) return;
    lookedUp.current = true;
    (async () => {
      try {
        setChatLoading(true);
        const existing = findBuyerConversation(await api.messages.conversations(), listing);
        if (existing) {
          setConvId(existing.id);
          const msgs = await api.messages.getMessages(existing.id);
          setChatMessages((prev) => appendNewMessages(msgs || [], prev));
        }
      } catch (e) {
        console.error(e);
      } finally {
        setChatLoading(false);
      }
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional: only when the chat opens
  }, [open]);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 300);
      chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [open, chatMessages]);

  const sendMessage = async () => {
    const text = messageText.trim();
    if (!text || sending) return;

    setSending(true);
    try {
      if (!convId) {
        const res = await api.messages.startConversation(listing.id, text);
        setConvId(res.conversation_id);
        // Added to what is shown, never replacing an earlier conversation.
        setChatMessages((prev) => appendNewMessages(prev, [res.message]));
        toast({ title: t("id_message_sent"), description: t("id_message_delivered", { name: listing.seller_username }) });
      } else {
        const msg = await api.messages.sendMessage(convId, text);
        setChatMessages((prev) => appendNewMessages(prev, [msg]));
      }
      setMessageText("");
    } catch (err) {
      toast({ title: t("id_send_failed"), description: err.message, variant: "destructive" });
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            key="backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50"
          />

          <motion.div
            key="panel"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 30, stiffness: 300 }}
            className="fixed bottom-0 left-0 right-0 max-w-[430px] mx-auto z-50 bg-card rounded-t-[2rem] shadow-2xl flex flex-col"
            style={{ maxHeight: "75vh" }}
          >
            <div className="flex justify-center pt-3 pb-1">
              <div className="w-10 h-1.5 rounded-full bg-muted-foreground/20" />
            </div>

            <div className="flex items-center justify-between px-5 py-3 border-b border-border/30">
              <div className="flex items-center gap-3">
                <Avatar className="h-10 w-10 border border-primary/20">
                  <AvatarImage src={listing.seller_avatar} />
                  <AvatarFallback className="bg-primary/10 text-primary font-black">{sellerInitial}</AvatarFallback>
                </Avatar>
                <div>
                  <p className="font-extrabold text-foreground leading-tight flex items-center gap-1.5">
                    {listing.seller_username}
                    {listing.seller_is_verified && <VerifiedBadge size={14} />}
                  <AccountTypeBadge type={listing.seller_account_type} />
                  </p>
                  <p className="text-xs text-muted-foreground font-medium line-clamp-1">{listing.title}</p>
                </div>
              </div>
              <button
                onClick={onClose}
                aria-label={t("dismiss")}
                className="h-9 w-9 rounded-full bg-muted flex items-center justify-center hover:bg-muted/80 transition-colors"
              >
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 min-h-[120px]">
              {chatLoading ? (
                <div className="flex justify-center py-6">
                  <Loader2 className="h-5 w-5 animate-spin text-primary" />
                </div>
              ) : chatMessages.length === 0 ? (
                <div className="text-center py-6">
                  <div className="text-4xl mb-2">👋</div>
                  <p className="text-sm font-bold text-muted-foreground">
                    {t("chatSayHi", { seller: listing.seller_username })}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    {t("chatStartHint")}
                  </p>
                </div>
              ) : (
                chatMessages.map((msg) => {
                  const isMine = msg.sender_id === user?.id;
                  return (
                    <div key={msg.id} className={`flex ${isMine ? "justify-end" : "justify-start"}`}>
                      <div
                        // [overflow-wrap:anywhere]: a long link or word breaks inside the bubble (N4).
                        className={`max-w-[75%] px-4 py-2.5 rounded-2xl text-sm font-medium leading-snug [overflow-wrap:anywhere] ${
 isMine
 ?"btn-lavender rounded-br-md"
 :"bg-muted text-foreground rounded-bl-md"
 }`}
                      >
                        {/* A photo sent from the chat page: a short label here. */}
                        {msg.body || (msg.attachments?.length > 0 && (
                          <span className="inline-flex items-center gap-1"><Camera className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{t("msg_photo_preview")}</span>
                        ))}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={chatEndRef} />
            </div>

            <div className="px-4 pb-6 pt-3 border-t border-border/20">
              <div className="flex items-center gap-2 bg-muted rounded-2xl px-4 py-2">
                <input
                  ref={inputRef}
                  type="text"
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={t("id_message_placeholder", { name: listing.seller_username })}
                  className="flex-1 bg-transparent text-sm font-medium outline-none placeholder:text-muted-foreground"
                  disabled={sending}
                />
                <motion.button
                  whileTap={{ scale: 0.94 }}
                  onClick={sendMessage}
                  aria-label={t("a11y_send")}
                  disabled={!messageText.trim() || sending}
                  className="h-9 w-9 rounded-xl btn-lavender flex items-center justify-center disabled:opacity-40 transition-opacity"
                >
                  {sending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                </motion.button>
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
