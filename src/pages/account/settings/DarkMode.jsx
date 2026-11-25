// Settings → Dark mode on/off (moved here from the page headers to keep them light).
import { useTranslation } from "react-i18next";
import { Moon } from "lucide-react";
import { useTheme } from "@/context/ThemeContext";

export function DarkMode() {
  const { t } = useTranslation();
  const { theme, toggleTheme } = useTheme();
  const on = theme === "dark";
  return (
    <div className="bg-card rounded-3xl card-shadow px-5 py-4 flex items-center gap-4" data-testid="dark-mode">
      <p className="flex-1 text-sm font-bold text-foreground flex items-center gap-1.5">
        <Moon className="h-3.5 w-3.5 text-primary" />
        {t("set_dark_mode")}
      </p>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={t("set_dark_mode")}
        onClick={toggleTheme}
        className={`w-12 h-6 rounded-full transition-colors relative shrink-0 ${on ? "bg-primary" : "bg-muted"}`}
        data-testid="dark-mode-switch"
      >
        <span className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? "left-7" : "left-1"}`} />
      </button>
    </div>
  );
}
