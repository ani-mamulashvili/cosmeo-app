import { useParams, useLocation, Link } from "wouter";
import {
  ChevronLeft, Send, Loader2, AlertTriangle, X, ImagePlus, Ban,
} from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { motion, AnimatePresence } from "framer-motion";
import { useState, useEffect, useRef, useCallback } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/useToast";
import { useTranslation } from "react-i18next";
import { formatClock, formatChatDay } from "@/lib/dates";
import { prepareImageFile, MAX_CHAT_IMAGE_BYTES, IMAGE_ACCEPT } from "@/lib/imageUtils";
import ConfirmModal from "@/components/ConfirmModal";
import MemberSince from "@/components/MemberSince";
import ReportSheet from "@/components/ReportSheet";
import MemberMenu from "@/components/MemberMenu";
import { appendNewMessages, mergeMessages, refreshAfterId } from "@/lib/chatMessages";
import { ChatItemStrip } from "./ChatItem";
import { MessengerLayout, useWideMessenger, conversationsChanged } from "./MessengerLayout";
import { memberName, isDeletedMember } from "@/lib/memberName";

// ─── Keyword → warning key map ────────────────────────────────────────────────
const KEYWORD_RULES = [
  {
    // Links first: fake "receive your payment" / courier pages that steal card
    // details are the most common trick on classifieds sites.
    patterns: /https?:\/\/|www\.|\b[a-z0-9-]+\.(ge|com|net|org|link|site|online|top|xyz|ly|me)\b\/?/i,
    warnKey: "chatWarn_link",
  },
  {
    patterns: /გადმო?ვ?ი?ც?ხ?ო?ვ?|transfer|გადარიცხ|გადახდ|გადაიხად|bank|ბანკ|card|ბარათ|crypto|крипто/i,
    warnKey: "chatWarn_transfer",
  },
  {
    patterns: /ship|shipped|shipping|გამო?გ?ზ?ა?ვ?ნ|courier|კურიერ|post|ფოსტ|delivery|მიტანა/i,
    warnKey: "chatWarn_shipping",
  },
  {
    patterns: /telegram|whatsapp|viber|signal|instagram|dm me|dm you|პირად|პირადად|move.*chat|chat.*move/i,
    warnKey: "chatWarn_offplatform",
  },
  {
    patterns: /deposit|დეპოზიტ|advance|წინასწარ|advance.*pay|pay.*advance|reserve.*pay/i,
    warnKey: "chatWarn_deposit",
  },
];

function detectWarning(text) {
  for (const rule of KEYWORD_RULES) {
    if (rule.patterns.test(text)) return rule.warnKey;
  }
  return null;
}

// ─── Inline safety banner ─────────────────────────────────────────────────────
function SafetyBanner({ warnKey, onDismiss }) {
  const { t } = useTranslation();
  return (
    <AnimatePresence>
      {warnKey && (
        <motion.div
          key={warnKey}
          initial={{ opacity: 0, y: 6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 4, scale: 0.98 }}
          transition={{ duration: 0.2 }}
          className="mx-4 mb-2 rounded-2xl border border-info bg-info-soft px-3 py-2.5 flex items-start gap-2.5 shadow-sm"
        >
          <AlertTriangle size={15} className="text-info-ink shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-[12.5px] leading-snug text-info-ink font-medium">
              {t(warnKey)}
            </p>
            <Link href="/terms">
              <span className="text-[11.5px] font-bold text-info-ink hover:opacity-80 transition-opacity underline underline-offset-2 mt-0.5 inline-block">
                {t("chatSafetyLearnMore")} →
              </span>
            </Link>
          </div>
          <button
            onClick={onDismiss}
            // 28 px tap area around the same small ×; the negative margin
            // keeps the notice its old size (N7: it was 13×13 px).
            className="shrink-0 -m-1.5 h-7 w-7 flex items-center justify-center rounded-full text-info-ink hover:opacity-80 transition-opacity"
            aria-label={t("dismiss")}
          >
            <X size={13} />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// How often an open chat checks for new messages.
const CHAT_POLL_MS = 5000;

// ─── Main Chat page ───────────────────────────────────────────────────────────
export default function Chat() {
  const { id } = useParams();
  const { user } = useAuth();
  const { toast } = useToast();
  // Computers: the chat is the right side of the messenger (P27).
  const wide = useWideMessenger();
  const [, setLocation] = useLocation();
  const { t, i18n } = useTranslation();

  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [convMeta, setConvMeta] = useState(null);
  // The address points at no conversation of this account (wrong link, or
  // someone else's chat): say so instead of showing an empty chat to type in.
  const [notFound, setNotFound] = useState(false);
  const endRef = useRef(null);
  const inputRef = useRef(null);
  const imageInputRef = useRef(null);

  // ── Chat image attachment state ──────────────────────────────────────────
  // Mirrors the Sell.jsx upload pattern: an instant local blob preview shows
  // immediately, the real upload (through the same R2 + sharp pipeline used
  // for listing photos) happens in the background, and `pendingImage.url`
  // only gets set once it succeeds. Sending is blocked while status is
  // "uploading" so a message is never sent with a null image URL.
  const [pendingImage, setPendingImage] = useState(null); // { previewUrl, url, thumbUrl, status: 'uploading'|'done'|'error', error }

  // Warning + report state
  const [activeWarn, setActiveWarn] = useState(null);
  const [dismissedWarns, setDismissedWarns] = useState(new Set());
  const [reportOpen, setReportOpen] = useState(false);

  // Blocking (you blocked the other member: nobody can write here)
  const [blocked, setBlocked] = useState(false);
  const [blockConfirmOpen, setBlockConfirmOpen] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);

  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs only when the listed values change (intentional)
  useEffect(() => { loadMessages(); }, [id]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  // New messages arrive while the chat is open: every few seconds (only while
  // this tab is visible) ask for messages newer than the last one shown, and
  // right away when the tab becomes visible again.
  const messagesRef = useRef(messages);
  useEffect(() => { messagesRef.current = messages; }, [messages]);
  useEffect(() => {
    if (loading || notFound) return undefined;
    let busy = false;
    async function poll() {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        // From just before my oldest unread message, so "Sent" can turn
        // into "Read" (P26); otherwise only newer messages.
        const after = refreshAfterId(messagesRef.current, user?.id);
        const fresh = await api.messages.getMessages(id, after || undefined);
        if (fresh?.length) setMessages((prev) => mergeMessages(prev, fresh));
      } catch {
        // A missed refresh is fine; the next one catches up.
      } finally {
        busy = false;
      }
    }
    const timer = setInterval(poll, CHAT_POLL_MS);
    const onVisible = () => { if (document.visibilityState === "visible") poll(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [id, loading, notFound, user?.id]);

  async function loadMessages() {
    try {
      setLoading(true);
      setNotFound(false);
      const msgs = await api.messages.getMessages(id);
      setMessages(msgs || []);
      const convs = await api.messages.conversations();
      const meta = (convs || []).find((c) => String(c.id) === String(id));
      setConvMeta(meta || null);
      setBlocked(Boolean(meta?.blocked_by_me));
      // Opening the chat marked its messages read: the sidebar's count follows.
      conversationsChanged();
    } catch (err) {
      // 404 = not a conversation of this account. Other errors (offline, server
      // trouble) keep the chat as it was; the regular refresh tries again.
      if (err?.status === 404) setNotFound(true);
      else console.error(err);
    } finally {
      setLoading(false);
    }
  }

  // The person RECEIVING a scam link or an advance-payment request is the one
  // at risk, so the newest message from the other person is checked too.
  const lastIncoming = [...messages].reverse().find((m) => m.sender_id !== user?.id && m.body);
  const incomingWarnRef = useRef(null);
  useEffect(() => {
    if (!lastIncoming) return;
    const warnKey = detectWarning(lastIncoming.body);
    incomingWarnRef.current = warnKey;
    if (warnKey && !dismissedWarns.has(warnKey)) setActiveWarn(warnKey);
  }, [lastIncoming?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keyword scanner — fires on every keystroke
  const handleTextChange = useCallback((e) => {
    const val = e.target.value;
    setText(val);
    const warnKey = detectWarning(val);
    if (warnKey && !dismissedWarns.has(warnKey)) {
      setActiveWarn(warnKey);
    } else if (!warnKey) {
      // Keep a warning raised by the other person's message until it is dismissed.
      const incoming = incomingWarnRef.current;
      setActiveWarn(incoming && !dismissedWarns.has(incoming) ? incoming : null);
    }
  }, [dismissedWarns]);

  function dismissWarn() {
    setDismissedWarns((prev) => new Set(prev).add(activeWarn));
    setActiveWarn(null);
  }

  async function handleImageSelect(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const previewUrl = URL.createObjectURL(file);
    setPendingImage({ previewUrl, url: null, thumbUrl: null, status: "uploading", error: null });

    try {
      const prepared = await prepareImageFile(file, { maxBytes: MAX_CHAT_IMAGE_BYTES });
      const { url, thumbUrl } = await api.upload.chatImage(prepared);
      setPendingImage((prev) =>
        prev && prev.previewUrl === previewUrl ? { ...prev, url, thumbUrl, status: "done" } : prev
      );
    } catch (err) {
      setPendingImage((prev) =>
        prev && prev.previewUrl === previewUrl
          ? { ...prev, status: "error", error: err.message || t("imageUploadFailed") }
          : prev
      );
      toast({ title: t("imageUploadFailed"), description: err.message, variant: "destructive" });
    }
  }

  function removePendingImage() {
    setPendingImage((prev) => {
      if (prev?.previewUrl) setTimeout(() => URL.revokeObjectURL(prev.previewUrl), 0);
      return null;
    });
  }

  async function sendMessage() {
    const trimmed = text.trim();
    const hasImage = pendingImage && pendingImage.status === "done" && pendingImage.url;
    const imageStillUploading = pendingImage && pendingImage.status === "uploading";
    if ((!trimmed && !hasImage) || sending || imageStillUploading) return;
    setSending(true);
    try {
      const msg = await api.messages.sendMessage(
        id,
        trimmed,
        hasImage ? { url: pendingImage.url, thumbUrl: pendingImage.thumbUrl } : undefined
      );
      // The refresh may already have brought this message: never show it twice.
      setMessages((prev) => appendNewMessages(prev, [msg]));
      conversationsChanged();
      setText("");
      setActiveWarn(null);
      if (pendingImage?.previewUrl) URL.revokeObjectURL(pendingImage.previewUrl);
      setPendingImage(null);
    } catch (err) {
      toast({ title: t("failedToSend"), description: err.message, variant: "destructive" });
    } finally {
      setSending(false);
    }
  }

  function handleKeyDown(e) {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  }

  // A deleted account has no profile page to open and a translated label.
  const otherName    = memberName(convMeta?.other_username, t);
  const profileHref  = convMeta?.other_username && !isDeletedMember(convMeta.other_username)
    ? `/u/${encodeURIComponent(convMeta.other_username)}` : null;
  const otherAvatar  = convMeta?.other_avatar   || null;
  const otherInitial = otherName.slice(0, 2).toUpperCase();
  const otherUserId  = convMeta?.other_user_id  || null;
  const listingId    = convMeta?.listing_id     || null;

  // The seller marks the item sold from the chat (P25), as on the item page.
  const [marking, setMarking] = useState(false);
  async function markSold() {
    if (!listingId || marking) return;
    setMarking(true);
    setConvMeta((prev) => (prev ? { ...prev, listing_state: "sold" } : prev));
    try {
      await api.listings.markSold(listingId);
      window.dispatchEvent(new Event("kosmeo:listingChanged"));
      conversationsChanged();
      toast({ title: t("markedAsSold") });
    } catch (err) {
      setConvMeta((prev) => (prev ? { ...prev, listing_state: "available" } : prev));
      toast({ title: t("error"), description: err.message, variant: "destructive" });
    } finally {
      setMarking(false);
    }
  }

  async function setBlock(block) {
    if (!otherUserId || blockBusy) return;
    setBlockBusy(true);
    try {
      if (block) await api.blocks.block(otherUserId);
      else await api.blocks.unblock(otherUserId);
      setBlocked(block);
      setBlockConfirmOpen(false);
      toast({ title: t(block ? "block_done" : "unblock_done", { name: otherName }) });
    } catch (err) {
      toast({ title: t("err_generic"), description: err.message, variant: "destructive" });
    } finally {
      setBlockBusy(false);
    }
  }

  const formatTime = (ts) => formatClock(ts);
  // My newest message: the one that shows "Sent" or "Read".
  const lastMineId = [...messages].reverse().find((m) => m.sender_id === user?.id)?.id;

  if (notFound) {
    const notFoundView = (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 p-8 text-center" data-testid="chat-not-found">
        <p className="text-lg font-black text-foreground">{t("chat_not_found_title")}</p>
        <p className="max-w-sm text-sm font-medium text-muted-foreground">{t("chat_not_found_body")}</p>
        <button type="button" onClick={() => setLocation("/messages")}
          className="mt-2 rounded-2xl bg-primary/10 px-5 py-2.5 text-sm font-bold text-primary hover:bg-primary/20">
          {t("msg_inbox")}
        </button>
      </div>
    );
    return wide ? <MessengerLayout activeId={id}>{notFoundView}</MessengerLayout> : notFoundView;
  }

  const chatView = (
    <div className={wide ? "flex h-full min-h-0 flex-col" : "flex flex-col h-full bg-background page-col-narrow"}>

      {/* Header */}
      <div className={wide ? "border-b border-border/40 px-4 py-3" : "page-header md:px-0"} data-page-header>
        <div className="flex items-center gap-3">
          {/* No back arrow in the messenger: the chats are on the left. */}
          {!wide && <button
            onClick={() => setLocation("/messages")}
            aria-label={t("goBack")}
            className="h-10 w-10 rounded-full bg-muted flex items-center justify-center hover:bg-muted/80 transition-colors shrink-0"
          >
            <ChevronLeft className="h-5 w-5 text-foreground" />
          </button>}

          <Link
            href={profileHref || "#"}
            onClick={(e) => { if (!profileHref) e.preventDefault(); }}
            className="flex flex-1 min-w-0 items-center gap-3"
            data-testid="chat-member-link"
          >
          <Avatar className="h-11 w-11 border-2 border-primary/20 shrink-0">
            <AvatarImage src={otherAvatar} />
            <AvatarFallback className="bg-primary/10 text-primary font-black">{otherInitial}</AvatarFallback>
          </Avatar>

          <div className="flex-1 min-w-0">
            <p className="font-extrabold text-foreground leading-tight truncate">{otherName}</p>
            <MemberSince createdAt={convMeta?.other_created_at} sales={convMeta?.other_sales} />
          </div>
          </Link>

          {/* Phones: the one language button, as on every page (C6). */}
          <span className="md:hidden"><LanguageSwitcher /></span>

          {/* Report / block: one quiet menu */}
          <MemberMenu
            blocked={blocked}
            disabled={!otherUserId || blockBusy}
            onReport={() => setReportOpen(true)}
            onBlock={() => setBlockConfirmOpen(true)}
            onUnblock={() => setBlock(false)}
          />
        </div>
      </div>

      {/* The item this chat is about (P25) */}
      <div className={wide ? "px-4 pt-3" : "md:mt-3"}>
        <ChatItemStrip meta={convMeta} onMarkSold={markSold} marking={marking} />
      </div>

      {/* Messages */}
      <div data-testid="chat-messages" className={`flex-1 overflow-y-auto py-6 space-y-3 ${wide ? "px-4 min-h-0" : "px-4 md:px-0"}`}>
        {loading ? (
          <div className="flex justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
          </div>
        ) : messages.length === 0 ? (
          <motion.div
            initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
            className="flex flex-col items-center justify-center py-24 text-center"
          >
            <div className="text-5xl mb-4">👋</div>
            <p className="font-bold text-foreground mb-1">{t("startConversation")}</p>
            <p className="text-sm text-muted-foreground">{t("chatStartHint")}</p>
          </motion.div>
        ) : (
          messages.map((msg, i) => {
            const isMine = msg.sender_id === user?.id;
            const isMyLast = isMine && msg.id === lastMineId;
            const showDate =
              i === 0 ||
              new Date(msg.created_at).toDateString() !==
                new Date(messages[i - 1]?.created_at).toDateString();
            return (
              <div key={msg.id}>
                {showDate && (
                  <div className="flex justify-center my-3">
                    <span className="text-[10px] font-bold text-muted-foreground bg-muted px-3 py-1 rounded-full">
                      {formatChatDay(msg.created_at, i18n.language)}
                    </span>
                  </div>
                )}
                <motion.div
                  initial={{ opacity: 0, y: 8, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ duration: 0.18 }}
                  className={`flex items-end gap-2 ${isMine ? "justify-end" : "justify-start"}`}
                >
                  {!isMine && (
                    <Avatar className="h-7 w-7 border border-border/50 shrink-0 mb-1">
                      <AvatarImage src={msg.avatar_url} />
                      <AvatarFallback className="bg-primary/10 text-primary font-black text-[10px]">
                        {memberName(msg.username, t).slice(0, 2).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                  )}
                  <div className={`max-w-[72%] ${isMine ? "items-end" : "items-start"} flex flex-col gap-1`}>
                    {/* Attachments load from message_attachments via the API on every
                        fetch, so they persist and re-render correctly after a refresh —
                        nothing here depends on ephemeral local (blob:) state. */}
                    {(msg.attachments || []).map((att) => (
                      <a
                        key={att.id}
                        href={att.url}
                        target="_blank"
                        rel="noreferrer"
                        className="block max-w-[220px] rounded-2xl overflow-hidden border border-border/30"
                      >
                        {/* The small version in the bubble; tapping opens the full photo. */}
                        <img
                          src={att.thumbUrl || att.url}
                          alt={t("chat_photo_alt", { name: msg.username ? memberName(msg.username, t) : "" })}
                          loading="lazy"
                          className="w-full h-auto max-h-[260px] object-cover bg-muted"
                        />
                      </a>
                    ))}
                    {msg.body && (
                      <div
                        // [overflow-wrap:anywhere]: a long link or word breaks inside the bubble
                        // instead of pushing it off the screen (N4).
                        className={`px-4 py-2.5 rounded-2xl text-sm font-medium leading-snug [overflow-wrap:anywhere] ${
 isMine
 ?"btn-lavender rounded-br-sm"
 :"bg-muted text-foreground rounded-bl-sm"
 }`}
                      >
                        {msg.body}
                      </div>
                    )}
                    <span className="text-[10px] text-muted-foreground font-medium px-1">
                      {formatTime(msg.created_at)}
                      {/* My last message: "Sent", then "Read" once opened (P26). */}
                      {isMyLast && (
                        <span data-testid="chat-read-state" className={msg.is_read ? "font-bold text-primary" : ""}>
                          {" · "}{msg.is_read ? t("msg_read") : t("msg_sent")}
                        </span>
                      )}
                    </span>
                  </div>
                </motion.div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {/* Safety banner — sits just above the input bar */}
      <SafetyBanner warnKey={activeWarn} onDismiss={dismissWarn} />

      {/* Input Bar */}
      <div className={wide ? "border-t border-border/20 bg-card px-4 pb-4 pt-3" : "sticky bottom-0 bg-card/95 backdrop-blur-xl border-t border-border/20 px-4 md:px-0 pb-8 pt-3"}>

        {/* Pending image preview — shown above the input row while an image
            is attached, uploading, or failed. */}
        {pendingImage && (
          <div className="mb-2 flex items-center gap-2">
            <div className="relative h-16 w-16 rounded-xl overflow-hidden bg-muted shrink-0 border border-border/40">
              <img src={pendingImage.thumbUrl || pendingImage.previewUrl} alt="" className="w-full h-full object-cover" />
              {pendingImage.status === "uploading" && (
                <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                  <Loader2 className="h-4 w-4 text-white animate-spin" />
                </div>
              )}
              {pendingImage.status === "error" && (
                <div className="absolute inset-0 bg-destructive/60 flex items-center justify-center">
                  <AlertTriangle className="h-4 w-4 text-white" />
                </div>
              )}
              <button
                type="button"
                onClick={removePendingImage}
                aria-label={t("removeImageAttachment")}
                className="absolute top-0 right-0 h-7 w-7 flex items-start justify-end p-0.5"
              >
                {/* Same 20 px circle as before; the tap area around it is 28 px (N7). */}
                <span className="h-5 w-5 rounded-full bg-black/60 flex items-center justify-center">
                  <X className="h-3 w-3 text-white" />
                </span>
              </button>
            </div>
            <span className="text-xs font-medium text-muted-foreground">
              {pendingImage.status === "uploading"
                ? t("uploadingImageLabel")
                : pendingImage.status === "error"
                  ? pendingImage.error
                  : null}
            </span>
          </div>
        )}

        {blocked && (
          <div className="mb-2 flex items-center gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-2.5 text-red-700 dark:border-red-900/50 dark:bg-red-900/20 dark:text-red-300" data-testid="blocked-bar">
            <Ban className="h-4 w-4 shrink-0" />
            <p className="flex-1 text-xs font-semibold leading-snug">{t("block_banner", { name: otherName })}</p>
            <button onClick={() => setBlock(false)} disabled={blockBusy} className="text-xs font-extrabold underline shrink-0 disabled:opacity-50">
              {t("unblock")}
            </button>
          </div>
        )}

        <div className={`flex items-center gap-2 bg-muted rounded-2xl px-4 py-2.5 ${blocked ? "opacity-50 pointer-events-none" : ""}`}>
          <input
            ref={imageInputRef}
            type="file"
            accept={IMAGE_ACCEPT}
            className="hidden"
            onChange={handleImageSelect}
          />
          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            disabled={blocked || sending || pendingImage?.status === "uploading"}
            aria-label={t("attachImage")}
            className="h-9 w-9 shrink-0 rounded-xl flex items-center justify-center text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors disabled:opacity-40"
          >
            <ImagePlus className="h-5 w-5" />
          </button>
          <input
            ref={inputRef}
            type="text"
            value={text}
            onChange={handleTextChange}
            onKeyDown={handleKeyDown}
            placeholder={t("typeMessage")}
            className="flex-1 bg-transparent text-sm font-medium outline-none placeholder:text-muted-foreground"
            disabled={blocked || sending}
          />
          <motion.button
            whileTap={{ scale: 0.94 }}
            onClick={sendMessage}
            aria-label={t("a11y_send")}
            disabled={
              blocked ||
              (!text.trim() && !(pendingImage?.status === "done")) ||
              sending ||
              pendingImage?.status === "uploading"
            }
            className="h-10 w-10 rounded-xl btn-lavender flex items-center justify-center disabled:opacity-40 transition-opacity"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </motion.button>
        </div>
      </div>

      {/* Block confirmation */}
      <ConfirmModal
        open={blockConfirmOpen}
        variant="destructive"
        icon={Ban}
        title={t("block_confirm_title", { name: otherName })}
        description={t("block_confirm_body")}
        confirmLabel={t("block_btn_label")}
        loading={blockBusy}
        onCancel={() => setBlockConfirmOpen(false)}
        onConfirm={() => setBlock(true)}
      />

      {/* Report sheet */}
      <ReportSheet
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        // The URL param is a string; the reports API requires a number and
        // rejected every chat report with a 400 before this conversion.
        conversationId={Number(id) || null}
        reportedUserId={otherUserId}
        listingId={listingId}
      />
    </div>
  );

  return wide ? <MessengerLayout activeId={id}>{chatView}</MessengerLayout> : chatView;
}
