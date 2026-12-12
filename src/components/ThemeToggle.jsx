import { Sun, Moon } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { useTheme } from "@/context/ThemeContext";
import { useTranslation } from "react-i18next";
import { EASE_SOFT, EASE_STANDARD } from "@/lib/motion";

/**
 * Sleek Sun/Moon toggle — mirrors the 34px control-group sizing used by
 * LanguageSwitcher / avatar buttons in the headers it lives in. The icon
 * turns a little (35°) and fades into the other one while the page's colours
 * glide to the new theme (ThemeContext).
 */
export default function ThemeToggle({ className = "" }) {
  const { theme, toggleTheme } = useTheme();
  const { t } = useTranslation();
  const isDark = theme === "dark";

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? t("switchToLight", "Switch to light mode") : t("switchToDark", "Switch to dark mode")}
      data-testid="button-theme-toggle"
      className={`press-dip relative h-[34px] w-[34px] rounded-full bg-muted flex items-center justify-center hover:bg-muted/70 shrink-0 ${className}`}
    >
      {/* The two icons cross over each other (no empty moment in between). */}
      <AnimatePresence initial={false}>
        <motion.span
          key={isDark ? "sun" : "moon"}
          initial={{ rotate: -35, opacity: 0, scale: 0.9 }}
          animate={{ rotate: 0, opacity: 1, scale: 1, transition: { duration: 0.24, ease: EASE_SOFT } }}
          exit={{ rotate: 35, opacity: 0, scale: 0.9, transition: { duration: 0.16, ease: EASE_STANDARD } }}
          className="absolute inset-0 flex items-center justify-center"
        >
          {isDark ? <Sun className="h-4 w-4 text-foreground" /> : <Moon className="h-4 w-4 text-foreground" />}
        </motion.span>
      </AnimatePresence>
    </button>
  );
}
