import { Link, useLocation } from "wouter";
import { Home, Compass, PlusCircle, MessageCircle, User } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/hooks/useAuth";
import { api } from "@/lib/api";
import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { SETTLE } from "@/lib/motion";

// The unread-messages badge refreshes once a minute, only while this tab is
// visible, and only on phones (on computers this bar is hidden). Every check
// is a request to the server, so idle open tabs must not keep asking.
const POLL_INTERVAL = 60_000;
const DESKTOP_QUERY = "(min-width: 768px)";

function useIsPhone() {
  const [isPhone, setIsPhone] = useState(() => !window.matchMedia?.(DESKTOP_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(DESKTOP_QUERY);
    if (!mq) return undefined;
    const onChange = () => setIsPhone(!mq.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);
  return isPhone;
}

export default function BottomNav() {
  const [location] = useLocation();
  const { t } = useTranslation();
  const { user } = useAuth();
  const [unreadCount, setUnreadCount] = useState(0);
  const isPhone = useIsPhone();
  const timerRef = useRef(null);
  const userId = user?.id;

  useEffect(() => {
    if (!userId || !isPhone) { setUnreadCount(0); return undefined; }
    async function fetchUnread() {
      if (document.visibilityState !== "visible") return;
      try {
        const { unread } = await api.messages.unreadCount();
        setUnreadCount(Number(unread) || 0);
      } catch {
        // Silently ignore — badge just won't update
      }
    }
    fetchUnread();
    timerRef.current = setInterval(fetchUnread, POLL_INTERVAL);
    const onVisible = () => { if (document.visibilityState === "visible") fetchUnread(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearInterval(timerRef.current); document.removeEventListener("visibilitychange", onVisible); };
  }, [userId, isPhone]);

  // Clear badge when user navigates to Messages
  useEffect(() => {
    if (location === "/messages") setUnreadCount(0);
  }, [location]);

  const navItems = [
    { href: "/home",     icon: Home,          labelKey: "home",     testId: "nav-home"     },
    { href: "/browse",   icon: Compass,       labelKey: "browse",   testId: "nav-browse"   },
    { href: "/sell",     icon: PlusCircle,    labelKey: "sell",     testId: "nav-sell",    highlight: true },
    // Short label: "შეტყობინებები" is too wide for a phone tab (and also means "notifications").
    { href: "/messages", icon: MessageCircle, labelKey: "nav_messages_short", testId: "nav-messages", badge: unreadCount },
    { href: "/profile",  icon: User,          labelKey: "profile",  testId: "nav-profile"  },
  ];

  if (location.startsWith("/item/") || location === "/sell") return null;

  return (
    <nav
      data-lang-fade
      className="md:hidden absolute bottom-0 left-0 right-0 z-50 flex h-20 items-center justify-around bg-card/95 px-2 pb-4 backdrop-blur-xl"
      style={{ boxShadow: "0 -4px 24px rgba(93,77,186,0.08)" }}
    >
      {navItems.map((item) => {
        const isActive = location === item.href || (item.href !== "/" && location.startsWith(item.href));
        const Icon = item.icon;

        if (item.highlight) {
          return (
            <Link
              key={item.href}
              href={item.href}
              className="group relative flex h-14 w-14 cursor-pointer items-center justify-center rounded-full btn-signature -top-4"
              data-testid={item.testId}
              aria-label={t(item.labelKey)}
            >
              <Icon className="h-6 w-6" aria-hidden="true" />
            </Link>
          );
        }

        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "group flex cursor-pointer flex-col items-center justify-center gap-1 flex-1 min-w-0 max-w-[72px] transition-colors relative",
              isActive ? "text-primary" : "text-muted-foreground hover:text-foreground"
            )}
            data-testid={item.testId}
          >
            {/* One highlight that slides to the active tab. */}
            {isActive && (
              <motion.div
                layoutId="bottom-nav-active"
                transition={SETTLE}
                className="absolute inset-0 bg-primary/10 rounded-xl -z-10 scale-[1.15]"
                aria-hidden="true"
              />
            )}

            {/* Icon + optional badge */}
            <div className="relative transition-transform duration-200 ease-out group-active:scale-[0.94] group-active:duration-75">
              <Icon className={cn("h-6 w-6 transition-transform", isActive && "scale-110")} />

              <AnimatePresence>
                {item.badge > 0 && (
                  <motion.span
                    key="badge"
                    initial={{ scale: 0, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0, opacity: 0 }}
                    transition={{ type: "spring", stiffness: 500, damping: 22 }}
                    className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 rounded-full bg-red-500 text-white text-[9px] font-black flex items-center justify-center px-1 shadow-[0_2px_8px_rgba(239,68,68,0.5)] leading-none"
                  >
                    {item.badge > 99 ? "99+" : item.badge}
                  </motion.span>
                )}
              </AnimatePresence>
            </div>

            <span className={cn("max-w-full truncate text-[10px] font-bold transition-opacity", isActive ? "opacity-100" : "opacity-70")}>
              {t(item.labelKey)}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
