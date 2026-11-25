import { useState } from "react";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { Mail } from "lucide-react";
import { api } from "@/lib/api";
import { useToast } from "@/hooks/useToast";
import { useTranslation } from "react-i18next";
import { useAuthStyles } from "@/lib/authStyles";
import AuthLayout from "@/components/AuthLayout";

export default function ForgotPassword() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const s = useAuthStyles();

  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!email) return;
    setLoading(true);
    try {
      await api.auth.forgotPassword(email);
      setSent(true);
    } catch (err) {
      toast({ title: t("err_generic"), description: err.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  // ── Success state ────────────────────────────────────────────────────────────
  if (sent) {
    return (
      <AuthLayout
        title={t("successResetEmail")}
        subtitle={email}
        badge={t("checkInboxBadge", "Check your inbox")}
        backHref="/login"
        backLabel={t("backToSignIn")}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ type: "spring", duration: 0.5 }}
          className="flex flex-col gap-4"
        >
          {/* Icon */}
          <div className="flex justify-center py-2">
            <div
              className="h-16 w-16 rounded-[1.25rem] flex items-center justify-center"
              style={s.iconBoxPurple}
            >
              <Mail className="h-8 w-8" style={{ color: s.isDark ? "#C3B4F8" : "#5D4DBA" }} strokeWidth={1.5} />
            </div>
          </div>

          <Link href="/login">
            <button className={s.outlineClass} style={s.outlineStyle}>
              {t("backToSignIn")}
            </button>
          </Link>
        </motion.div>
      </AuthLayout>
    );
  }

  // ── Form ─────────────────────────────────────────────────────────────────────
  return (
    <AuthLayout
      title={t("forgotPasswordTitle")}
      subtitle={t("forgotPasswordDesc")}
      badge={t("passwordResetBadge", "Password reset")}
      backHref="/login"
      backLabel={t("backToSignIn")}
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div>
          <label htmlFor="forgot-email" className={s.labelClass} style={s.labelStyle}>
            {t("email")}
          </label>
          <input
            id="forgot-email"
            type="email"
            placeholder={t("emailPlaceholder")}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            required
            className={s.inputClass}
            style={s.inputStyle}
          />
        </div>

        <button
          type="submit"
          className={s.submitClass + " mt-1"}
          style={s.submitStyle}
          disabled={loading}
        >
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
              {t("sending")}
            </span>
          ) : (
            t("resetLinkBtn")
          )}
        </button>
      </form>
    </AuthLayout>
  );
}
