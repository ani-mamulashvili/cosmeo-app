// Settings → Profile header: pick one of the ready-made header styles
// (src/lib/profileThemes.js). Saves as soon as one is tapped.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Palette } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/useToast";
import { PROFILE_THEMES, themeStyle } from "@/lib/profileThemes";

export function ProfileHeader() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { user, setUser } = useAuth();
  const [busy, setBusy] = useState(false);
  const current = user?.profile_theme || "default";

  async function pick(id) {
    if (busy || id === current) return;
    setBusy(true);
    try {
      const updated = await api.auth.updateMe({ profile_theme: id });
      setUser({ ...user, ...updated });
    } catch (err) {
      toast({ title: t("err_generic"), description: err.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bg-card rounded-3xl card-shadow p-5 flex flex-col gap-3" data-testid="profile-header-picker">
      <p className="text-sm font-bold text-foreground flex items-center gap-1.5">
        <Palette className="h-3.5 w-3.5 text-primary" />
        {t("theme_title")}
      </p>
      <div className="grid grid-cols-3 gap-2.5">
        {PROFILE_THEMES.map((theme) => {
          const active = current === theme.id;
          return (
            <button
              key={theme.id}
              type="button"
              onClick={() => pick(theme.id)}
              disabled={busy}
              aria-pressed={active}
              className={`flex flex-col items-center gap-1 rounded-2xl p-1.5 border-2 transition-colors ${active ? "border-primary" : "border-transparent hover:border-border"}`}
              data-testid={`theme-${theme.id}`}
            >
              <span
                className={`relative w-full h-11 rounded-xl overflow-hidden ${theme.background ? "" : "pastel-gradient"}`}
                style={themeStyle(theme.id) || undefined}
              >
                {active && (
                  <span className="absolute right-1 top-1 h-5 w-5 rounded-full bg-white/90 flex items-center justify-center">
                    <Check className="h-3 w-3 text-primary" />
                  </span>
                )}
              </span>
              <span className="text-[11px] font-bold text-foreground">{t(theme.labelKey)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
