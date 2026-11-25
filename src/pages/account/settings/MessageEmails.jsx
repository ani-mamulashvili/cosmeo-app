// Settings → "Email me when someone messages me". Saves as soon as it is
// switched (worker/lib/messageEmail.js decides when an email goes out).
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Mail } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/useToast";

export function MessageEmails() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { user, setUser } = useAuth();
  const [busy, setBusy] = useState(false);
  const on = user?.message_emails !== false;

  async function toggle() {
    if (busy) return;
    setBusy(true);
    try {
      const updated = await api.auth.updateMe({ message_emails: !on });
      setUser({ ...user, ...updated });
      toast({ title: t(!on ? "msgmail_on_done" : "msgmail_off_done") });
    } catch (err) {
      toast({ title: t("err_generic"), description: err.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bg-card rounded-3xl card-shadow p-5 flex items-center gap-4" data-testid="message-emails">
      <div className="flex-1 min-w-0">
        <p className="text-sm font-bold text-foreground flex items-center gap-1.5">
          <Mail className="h-3.5 w-3.5 text-primary" />
          {t("msgmail_title")}
        </p>
        <p className="text-xs text-muted-foreground font-medium mt-0.5 leading-relaxed">{t("msgmail_hint")}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={t("msgmail_title")}
        onClick={toggle}
        disabled={busy}
        className={`w-12 h-6 rounded-full transition-colors relative shrink-0 disabled:opacity-60 ${on ? "bg-primary" : "bg-muted"}`}
        data-testid="message-emails-switch"
      >
        <span className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? "left-7" : "left-1"}`} />
      </button>
    </div>
  );
}
