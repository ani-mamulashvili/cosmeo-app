// "Member since …" and completed sales for a member. Brand-new accounts are
// the usual scammers, so an account younger than 30 days is marked
// "New member" in amber instead.
import { useTranslation } from "react-i18next";
import { Clock } from "lucide-react";

const NEW_MEMBER_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

// compact: only "Member since …" / "New member" (no sales) — for tight headers.
export default function MemberSince({ createdAt, sales = 0, className = "", compact = false }) {
  const { t, i18n } = useTranslation();
  if (!createdAt) return null;
  const joined = new Date(createdAt);
  if (Number.isNaN(joined.getTime())) return null;
  const days = Math.max(0, Math.floor((Date.now() - joined.getTime()) / DAY_MS));
  const isNew = days < NEW_MEMBER_DAYS;
  const monthYear = joined.toLocaleDateString(i18n.language === "en" ? "en-GB" : "ka-GE", { month: "long", year: "numeric" });
  const since = isNew
    ? (compact ? t("trust_new_member_short") : days === 0 ? t("trust_new_member_today") : t("trust_new_member_days", { count: days }))
    : t("trust_member_since", { date: monthYear });
  const salesText = Number(sales) > 0 ? t("trust_sales", { count: Number(sales) }) : t("trust_no_sales");
  return (
    <p
      className={`flex items-start gap-1 text-[11.5px] leading-snug font-semibold ${isNew ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"} ${className}`}
      title={isNew ? t("trust_new_member_hint") : undefined}
      data-testid={isNew ? "member-new" : "member-since"}
    >
      <Clock className="h-3 w-3 shrink-0 mt-[2px]" />
      <span className="min-w-0">{compact ? since : `${since} · ${salesText}`}</span>
    </p>
  );
}
