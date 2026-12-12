// Settings → Account security: change the password (current one needed;
// every other device is signed out) and sign out on every device.
import { useState } from "react";
import { useLocation } from "wouter";
import { useTranslation } from "react-i18next";
import { KeyRound, LogOut } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/useToast";
import ConfirmModal from "@/components/ConfirmModal";

const MIN_PASSWORD = 8;

export function AccountSecurity() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { setUser, logout } = useAuth();
  const [, setLocation] = useLocation();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const [allBusy, setAllBusy] = useState(false);

  async function changePassword(e) {
    e.preventDefault();
    setError("");
    if (next.length < MIN_PASSWORD) return setError(t("sec_pw_too_short", { n: MIN_PASSWORD }));
    if (next !== repeat) return setError(t("sec_pw_mismatch"));
    setBusy(true);
    try {
      const { user, token } = await api.auth.changePassword(current, next);
      // This device keeps a fresh session; all others are signed out.
      try {
        localStorage.setItem("kosmeo_token", token);
        localStorage.removeItem("kosmeo_session_scope");
      } catch { /* storage blocked: the old session ends at the next check */ }
      setUser(user);
      setCurrent(""); setNext(""); setRepeat(""); setOpen(false);
      toast({ title: t("sec_pw_changed"), description: t("sec_pw_changed_body") });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function logoutEverywhere() {
    setAllBusy(true);
    try {
      await api.auth.logoutAll();
      logout();
      setLocation("/login");
    } catch (err) {
      toast({ title: t("err_generic"), description: err.message, variant: "destructive" });
      setAllBusy(false);
    }
  }

  const input = "w-full h-11 rounded-2xl bg-muted px-4 text-[15px] font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary/40";

  return (
    <section className="rounded-3xl bg-card card-shadow p-5 flex flex-col gap-3" data-testid="settings-security">
      <h2 className="type-heading text-foreground">{t("sec_title")}</h2>

      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="flex items-center gap-2 py-2 -my-2 text-sm font-bold text-primary hover:opacity-80 self-start" data-testid="btn-change-password">
          <KeyRound className="h-4 w-4" /> {t("sec_change_pw")}
        </button>
      ) : (
        <form onSubmit={changePassword} className="flex flex-col gap-2.5">
          <label className="text-[13px] font-bold text-muted-foreground">
            {t("sec_current_pw")}
            <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={`${input} mt-1`} required />
          </label>
          <label className="text-[13px] font-bold text-muted-foreground">
            {t("sec_new_pw", { n: MIN_PASSWORD })}
            <input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={`${input} mt-1`} required />
          </label>
          <label className="text-[13px] font-bold text-muted-foreground">
            {t("sec_repeat_pw")}
            <input type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} className={`${input} mt-1`} required />
          </label>
          {error && <p role="alert" className="text-sm font-medium text-error">{error}</p>}
          <p className="text-[12px] text-muted-foreground">{t("sec_pw_note")}</p>
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="h-11 px-5 rounded-2xl btn-lavender text-sm font-black disabled:opacity-60">
              {busy ? t("browse_loading") : t("sec_save_pw")}
            </button>
            <button type="button" onClick={() => { setOpen(false); setError(""); }} className="h-11 px-4 rounded-2xl bg-muted text-sm font-bold text-foreground">
              {t("cancel")}
            </button>
          </div>
        </form>
      )}

      <button type="button" onClick={() => setConfirmAll(true)} className="flex items-center gap-2 py-2 -my-2 text-sm font-bold text-foreground hover:opacity-80 self-start" data-testid="btn-logout-all">
        <LogOut className="h-4 w-4" /> {t("sec_logout_all")}
      </button>
      <p className="text-[12px] text-muted-foreground -mt-1">{t("sec_logout_all_note")}</p>

      <ConfirmModal
        open={confirmAll}
        title={t("sec_logout_all_q")}
        description={t("sec_logout_all_note")}
        confirmLabel={t("sec_logout_all")}
        loading={allBusy}
        onConfirm={logoutEverywhere}
        onCancel={() => setConfirmAll(false)}
      />
    </section>
  );
}
