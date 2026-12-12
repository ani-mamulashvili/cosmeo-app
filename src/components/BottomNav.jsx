import { Link, useLocation } from "wouter";
import { cn } from "@/lib/utils";
import { useTranslation } from "react-i18next";
import { motion } from "framer-motion";
import { SETTLE } from "@/lib/motion";
import { PHONE_NAV, isNavActive } from "@/lib/mainNav";
import UnreadBadge from "@/components/UnreadBadge";

// Phone tab bar. Its pages come from MAIN_NAV, the same list as the desktop
// menu, in the phone order (PHONE_NAV: Messages before Events, P22). App.jsx decides on which pages it shows (HIDE_BOTTOM_NAV_EXTRA) and
// passes the unread-messages count (useUnreadMessages, one check for both menus).
export default function BottomNav({ unread = 0 }) {
  const [location] = useLocation();
  const { t } = useTranslation();

  return (
    <nav
      data-lang-fade
      data-testid="bottom-nav"
      className="md:hidden absolute bottom-0 left-0 right-0 z-50 flex h-20 items-center justify-around bg-card/95 px-2 pb-4 backdrop-blur-xl"
      style={{ boxShadow: "0 -4px 24px rgba(93,77,186,0.08)" }}
    >
      {PHONE_NAV.map((item) => {
        const isActive = isNavActive(item.href, location, item.alsoActiveOn);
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
              {item.unread && <UnreadBadge count={unread} className="absolute -top-1.5 -right-1.5" />}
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
