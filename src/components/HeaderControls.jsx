import { Link } from "wouter";
import { motion } from "framer-motion";
import { useAuth } from "@/hooks/useAuth";
import { useTranslation } from "react-i18next";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import NotificationBell from "@/components/NotificationBell";

/**
 * Phones: the right side of a main page's header (C6): language, bell, and
 * the profile avatar. Day/night is on the profile page, not here (owner's
 * decision, polish list #1); computers have it in the top bar.
 * variant="avatar" → profile avatar or sign-in button (Home, Browse, Events, Messages)
 * variant="plain"  → no avatar (Profile: you are already on it)
 *
 * All three are 34px tall so they form one group.
 */
export default function HeaderControls({ variant = "avatar" }) {
  const { user } = useAuth();
  const { t } = useTranslation();

  return (
    <div className="md:hidden flex items-center gap-2 max-[399px]:gap-1.5 max-[359px]:gap-1 shrink-0">
      <LanguageSwitcher />
      <NotificationBell />

      {variant === "plain" ? null : user ? (
        <Link href="/profile">
          <motion.div
            whileTap={{ scale: 0.94 }}
            className="h-[34px] w-[34px] rounded-full btn-lavender flex items-center justify-center cursor-pointer shrink-0"
            aria-label={t("profile") || "Profile"}
          >
            {user.avatar_url ? (
              <img
                src={user.avatar_url}
                alt={user.username}
                className="h-[34px] w-[34px] rounded-full object-cover"
              />
            ) : (
              <span className="text-on-pastel font-bold text-[13px] leading-none">
                {user.username?.charAt(0).toUpperCase()}
              </span>
            )}
          </motion.div>
        </Link>
      ) : (
        <Link href="/login">
          <button className="h-[34px] px-3.5 rounded-full bg-primary/10 text-primary text-[12px] font-semibold hover:bg-primary/20 transition-colors shrink-0 whitespace-nowrap">
            {t("signIn")}
          </button>
        </Link>
      )}
    </div>
  );
}
