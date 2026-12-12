import { useState, useEffect, useLayoutEffect, useRef, useCallback } from "react";
import { Bell, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import { useLocation } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { formatAgo } from "@/lib/dates";
import { AnimatePresence, motion } from "framer-motion";
import { unfold } from "@/lib/motion";

const UNFOLD = unfold("top right");

// Localized message field for the current language, falling back to English.
function localizedMessage(n, lang) {
  if (lang?.startsWith("ka")) return n.message_ka || n.message_en;
  return n.message_en || n.message_ka;
}


// Notifications refresh twice a minute, only while this tab is visible.
const POLL_MS = 30_000;
// Space kept between the open list and the screen's edges.
const EDGE_GAP = 8;

export default function NotificationBell() {
  const { user } = useAuth();
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [, setLocation] = useLocation();
  const [notifications, setNotifications] = useState([]);
  // Set of notification IDs currently animating out
  const [dismissing, setDismissing] = useState(new Set());
  const containerRef = useRef(null);
  const listRef = useRef(null);
  // How far the open list is moved right so it stays on the screen. It hangs
  // from the bell's right edge; where the bell is not at the far right (the
  // Events and Profile headers on a 360 px phone) it started off the left edge
  // (bug N15, 2026-12-10, browser journey J8 on the phone).
  const [shiftRight, setShiftRight] = useState(0);

  const fetchNotifications = useCallback(async () => {
    if (!user || document.visibilityState !== "visible") return;
    try {
      const rows = await api.notifications.list();
      setNotifications(rows);
    } catch {
      // silent — notifications are non-critical
    }
  }, [user]);

  useEffect(() => {
    fetchNotifications();
    if (!user) return;
    const interval = setInterval(fetchNotifications, POLL_MS);
    const onVisible = () => { if (document.visibilityState === "visible") fetchNotifications(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearInterval(interval); document.removeEventListener("visibilitychange", onVisible); };
  }, [fetchNotifications, user]);

  useEffect(() => {
    function handleClickOutside(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useLayoutEffect(() => {
    if (!open || !containerRef.current || !listRef.current) return;
    const bellRight = containerRef.current.getBoundingClientRect().right;
    const left = bellRight - listRef.current.offsetWidth; // offsetWidth ignores the opening animation's scale
    setShiftRight(left < EDGE_GAP ? EDGE_GAP - left : 0);
  }, [open]);

  if (!user) return null;

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  async function handleNotificationClick(n) {
    // A notification about something (e.g. a followed member's new listing) opens it.
    if (n.link && n.link.startsWith("/")) { setOpen(false); setLocation(n.link); }
    if (!n.is_read) {
      try {
        await api.notifications.markRead(n.id);
        setNotifications((prev) =>
          prev.map((row) => (row.id === n.id ? { ...row, is_read: true } : row))
        );
      } catch {
        // ignore — non-critical
      }
    }
  }

  async function markAllRead() {
    const before = notifications;
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    try {
      await api.notifications.markAllRead();
    } catch {
      setNotifications(before); // nothing changed on the server
    }
  }

  async function handleDismiss(e, id) {
    // Stop the click from bubbling up to the row's mark-read handler
    e.stopPropagation();

    // Kick off the fade-out animation
    setDismissing((prev) => new Set(prev).add(id));

    // Wait for the CSS transition to finish, then remove from state
    setTimeout(() => {
      setNotifications((prev) => prev.filter((n) => n.id !== id));
      setDismissing((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }, 300);

    // Fire-and-forget API call — non-critical
    try {
      await api.notifications.dismiss(id);
    } catch {
      // ignore
    }
  }

  return (
    <div className="relative shrink-0" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={t("notifications")}
        data-testid="button-notification-bell"
        className="press-dip relative h-[34px] w-[34px] rounded-full bg-muted flex items-center justify-center hover:bg-muted/70"
      >
        <Bell className="h-4 w-4 text-foreground" />
        {unreadCount > 0 && (
          <span
            className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-blush text-on-pastel text-[9px] font-bold flex items-center justify-center shadow-[0_0_8px_rgba(236,72,153,0.8)]"
            data-testid="badge-unread-count"
          >
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      <AnimatePresence>
      {open && (
        <motion.div
          {...UNFOLD}
          ref={listRef}
          // Keep UNFOLD's own style (unfolds from the top-right corner, with
          // perspective) and add the on-screen shift; a bare style here
          // replaced it (bug N20).
          style={{ ...UNFOLD.style, right: -shiftRight }}
          className="absolute right-0 top-[calc(100%+8px)] w-80 max-w-[calc(100vw-16px)] rounded-2xl bg-popover border border-border shadow-2xl overflow-hidden z-[100]"
          data-testid="dropdown-notifications"
        >
          <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-foreground">{t("notifications")}</span>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                data-testid="btn-mark-all-read"
                className="text-[12px] font-bold text-primary hover:opacity-80"
              >
                {t("notif_mark_all_read")}
              </button>
            )}
          </div>
          <div className="max-h-96 overflow-y-auto no-scrollbar">
            {notifications.length === 0 ? (
              <div className="px-4 py-8 text-center text-sm text-muted-foreground">
                {t("notificationsEmpty")}
              </div>
            ) : (
              notifications.map((n) => {
                const isDismissing = dismissing.has(n.id);
                return (
                  <div
                    key={n.id}
                    data-testid={`notification-item-${n.id}`}
                    // Animate out: collapse height + fade opacity
                    style={{ maxHeight: isDismissing ? "0px" : "128px" }}
                    className={[
                      "relative group overflow-hidden",
                      "transition-[opacity,max-height] duration-300 ease-in-out",
                      isDismissing ? "opacity-0" : "opacity-100",
                    ].join(" ")}
                  >
                    {/* Main row — acts as the mark-read trigger */}
                    <button
                      type="button"
                      onClick={() => handleNotificationClick(n)}
                      className={`w-full text-left px-4 py-3 border-b border-border/70 last:border-b-0 transition-colors hover:bg-muted ${
                        !n.is_read ? "bg-lavender-soft/60" : ""
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        {!n.is_read && (
                          <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-blush shrink-0" />
                        )}
                        {/* pr-6 keeps the time and the text clear of the × button
                            (32 px at right-1; the row's px-4 gives 16 of the 36 px).
                            It covered the time on phones (bug N16). */}
                        <div className="flex-1 min-w-0 pr-6">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-bold uppercase tracking-wide text-primary">
                              {t(`notif_${n.type}`, { defaultValue: n.type })}
                            </span>
                            <span className="text-[10px] text-muted-foreground shrink-0" data-testid="notification-time">
                              {formatAgo(n.created_at, t)}
                            </span>
                          </div>
                          <p className="text-[13px] text-foreground leading-snug mt-0.5">
                            {localizedMessage(n, i18n.language)}
                          </p>
                          {n.link_gone && (
                            <p className="text-[11px] text-muted-foreground mt-0.5">{t("notif_link_gone")}</p>
                          )}
                        </div>
                      </div>
                    </button>

                    {/* Dismiss (X) button — top-right, revealed on group hover */}
                    <button
                      type="button"
                      aria-label={t("dismiss_notification")}
                      onClick={(e) => handleDismiss(e, n.id)}
                      className={[
                        "absolute top-1 right-1 z-10",
                        "h-8 w-8 rounded-full flex items-center justify-center",
                        "bg-muted hover:bg-destructive/80",
                        "text-muted-foreground hover:text-destructive-foreground",
                        "transition-all duration-150",
                        // Always visible on phones (no hover there); on computers
                        // it appears when the row is hovered or the button is focused.
                        "opacity-100 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100",
                      ].join(" ")}
                    >
                      <X className="h-3 w-3" strokeWidth={2.5} />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </motion.div>
      )}
      </AnimatePresence>
    </div>
  );
}
