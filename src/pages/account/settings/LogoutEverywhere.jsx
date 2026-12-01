// Settings → "Log out on all devices". Ends every login of the account (a
// lost phone, a shared computer), this one included, then goes to /login.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "wouter";
import { LogOut } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/useToast";
import ConfirmModal from "@/components/ConfirmModal";

export function LogoutEverywhere() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const { logout } = useAuth();
  const [, setLocation] = useLocation();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  async function confirm() {
    setBusy(true);
    try {
      await logout({ everywhere: true });
      setLocation("/login");
      toast({ title: t("logout_all_done") });
    } catch (err) {
      setBusy(false);
      toast({ title: t("err_generic"), description: err.message, variant: "destructive" });
    }
  }

  return (
    <div className="bg-card rounded-3xl card-shadow p-5 flex items-center gap-4" data-testid="logout-everywhere">
      <div className="flex-1 min-w-0">
        <p className="text-sm font-bold text-foreground flex items-center gap-1.5">
          <LogOut className="h-3.5 w-3.5 text-primary" />
          {t("logout_all_title")}
        </p>
        <p className="text-xs text-muted-foreground font-medium mt-0.5 leading-relaxed">{t("logout_all_hint")}</p>
      </div>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="tactile shrink-0 min-h-10 px-4 rounded-full bg-muted text-foreground text-xs font-bold hover:bg-muted/80"
        data-testid="logout-everywhere-button"
      >
        {t("logout_all_button")}
      </button>
      <ConfirmModal
        open={open}
        variant="default"
        icon={LogOut}
        title={t("logout_all_confirm_title")}
        description={t("logout_all_confirm_text")}
        confirmLabel={t("logout_all_button")}
        loading={busy}
        onCancel={() => !busy && setOpen(false)}
        onConfirm={confirm}
      />
    </div>
  );
}
