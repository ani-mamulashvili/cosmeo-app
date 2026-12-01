import { CONTACT_EMAIL } from "@/lib/contact";
import { ShieldAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/hooks/useAuth";

// Full-screen lockout shown instead of the app for any banned/suspended
// account. Rendered directly by AppShell — it intercepts every route.
export default function RestrictedScreen() {
  const { t } = useTranslation();
  const { logout } = useAuth();

  return (
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-[#110F26] px-6"
      data-testid="screen-restricted"
    >
      <div className="max-w-sm w-full text-center">
        <div className="mx-auto mb-6 h-16 w-16 rounded-full bg-red-500/10 flex items-center justify-center">
          <ShieldAlert className="h-8 w-8 text-red-500" />
        </div>
        <h1 className="type-title text-white mb-3">
          {t("accountRestrictedTitle")}
        </h1>
        <p className="text-sm text-white/75 leading-relaxed mb-8">
          {t("accountRestrictedBody")}
        </p>
        <div className="flex flex-col gap-3">
          <a
            href={`mailto:${CONTACT_EMAIL}`}
            className="w-full py-3 rounded-xl bg-white/10 text-white text-sm font-bold hover:bg-white/20 transition-colors"
            data-testid="link-contact-support"
          >
            {t("contactSupport")}
          </a>
          <button
            type="button"
            onClick={() => logout()}
            className="w-full py-3 rounded-xl text-white/70 text-sm font-semibold hover:text-white transition-colors"
            data-testid="button-restricted-logout"
          >
            {t("signOut", { defaultValue: "Sign Out" })}
          </button>
        </div>
      </div>
    </div>
  );
}
