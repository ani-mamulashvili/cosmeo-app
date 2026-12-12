import { useState, useEffect } from "react";
import { Link, useLocation } from "wouter";
import { Eye, EyeOff } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/useToast";
import { useTranslation } from "react-i18next";
import { useAuthStyles } from "@/lib/authStyles";
import AuthLayout from "@/components/AuthLayout";

export default function Login() {
  const { t, i18n } = useTranslation();
  const { login, user, loading: authLoading } = useAuth();
  const [, setLocation] = useLocation();

  // P15: someone already signed in (an old bookmark, the back button) goes
  // where signing in would take them, instead of seeing the form again.
  // "/" sends members on to Home and waitlisted members to the landing page.
  // Signing out clears the user before it navigates here, so it still lands
  // on this form. The admin sign-in page is a separate component.
  useEffect(() => {
    if (!authLoading && user) setLocation("/", { replace: true });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs only when the listed values change (intentional)
  }, [authLoading, user]);
  const { toast } = useToast();
  const s = useAuthStyles();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!email || !password) return;
    setLoading(true);
    try {
      await login(email, password);
      setLocation("/");
    } catch (err) {
      // A suspended member is told why and until when (sent only after the
      // right password).
      const ban = err.data || {};
      const extra = [
        ban.ban_reason ? t("login_suspended_reason", { reason: ban.ban_reason }) : "",
        ban.banned_until ? t("login_suspended_until", { date: new Date(ban.banned_until).toLocaleDateString(i18n.language === "en" ? "en-GB" : "ka-GE", { day: "numeric", month: "long", year: "numeric" }) }) : "",
      ].filter(Boolean).join(" ");
      toast({ title: t("login_failed"), description: extra ? `${err.message} ${extra}` : err.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  // Signed in: nothing to show while the effect above moves on (no form flash).
  if (user) return null;

  return (
    <AuthLayout
      title={t("signInTitle")}
      subtitle={t("authSubtitle", "Your cosplay world awaits")}
      badge={t("welcomeBackBadge", "Welcome back")}
      footer={
        <p className="text-[13px] font-medium" style={s.mutedStyle}>
          {t("noAccountYet", "No account yet?")}{" "}
          <Link href="/register">
            <span className="font-bold cursor-pointer hover:opacity-80 transition-opacity" style={s.linkStyle}>
              {t("createOne", "Create one")}
            </span>
          </Link>
        </p>
      }
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        {/* Email */}
        <div>
          <label htmlFor="login-email" className={s.labelClass} style={s.labelStyle}>
            {t("email")}
          </label>
          <input
            id="login-email"
            type="email"
            placeholder={t("emailPlaceholder")}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
            data-testid="input-login-email"
            className={s.inputClass}
            style={s.inputStyle}
          />
        </div>

        {/* Password */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="login-password" className={s.labelClass} style={{ ...s.labelStyle, marginBottom: 0 }}>
              {t("password")}
            </label>
            <Link href="/forgot-password">
              <span
                className="text-[11px] font-bold tracking-wide uppercase cursor-pointer hover:opacity-70 transition-opacity"
                style={s.linkStyle}
              >
                {t("forgotPassword")}
              </span>
            </Link>
          </div>
          <div className="relative">
            <input
              id="login-password"
              type={showPassword ? "text" : "password"}
              placeholder={t("passwordPlaceholder")}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
              data-testid="input-login-password"
              className={s.inputClass + " pr-11"}
              style={s.inputStyle}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              aria-label={showPassword ? t("a11y_hide_password") : t("a11y_show_password")}
              className="absolute right-0.5 top-1/2 -translate-y-1/2 h-10 w-10 flex items-center justify-center transition-opacity hover:opacity-70 focus:outline-none"
              style={{ color: s.isDark ? "rgba(255,255,255,0.72)" : "#605D76" }}
              tabIndex={-1}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Submit */}
        <button
          type="submit"
          disabled={loading}
          data-testid="btn-login-submit"
          className={s.submitClass + " mt-1"}
          style={s.submitStyle}
        >
          {/* Shimmer */}
          {!loading && (
            <span
              className="pointer-events-none absolute inset-0"
              style={{
                background: "linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.12) 50%, transparent 100%)",
                backgroundSize: "200% 100%",
                animation: "ag-shimmer 2.4s ease-in-out infinite",
              }}
            />
          )}
          {loading ? (
            <span className="flex items-center justify-center gap-2">
              <span className="h-4 w-4 rounded-full border-2 border-on-pastel/30 border-t-on-pastel animate-spin" />
              {t("signingIn")}
            </span>
          ) : (
            t("signInBtn")
          )}
        </button>
      </form>
    </AuthLayout>
  );
}
