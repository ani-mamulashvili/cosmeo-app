// "Member since …" for a member, or just "New member" (amber) for accounts
// younger than 30 days — brand-new accounts are the usual scammers. Sales are
// added only when there are some ("· 3 sales"); a member with no sales and no
// reviews already shows "New" instead of a star rating.
import { useTranslation } from "react-i18next";
import { Clock } from "lucide-react";

const NEW_MEMBER_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export default function MemberSince({ createdAt, sales = 0, className = "" }) {
  const { t, i18n } = useTranslation();
  if (!createdAt) return null;
  const joined = new Date(createdAt);
  if (Number.isNaN(joined.getTime())) return null;
  const isNew = Date.now() - joined.getTime() < NEW_MEMBER_DAYS * DAY_MS;
  const monthYear = joined.toLocaleDateString(i18n.language === "en" ? "en-GB" : "ka-GE", { month: "long", year: "numeric" });
  const since = isNew ? t("trust_new_member_short") : t("trust_member_since", { date: monthYear });
  const count = Number(sales) || 0;
  return (
    <p
      className={`flex items-start gap-1 text-[11.5px] leading-snug font-semibold ${isNew ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground"} ${className}`}
      title={isNew ? t("trust_new_member_hint") : undefined}
      data-testid={isNew ? "member-new" : "member-since"}
    >
      <Clock className="h-3 w-3 shrink-0 mt-[2px]" />
      <span className="min-w-0">{count > 0 ? `${since} · ${t("trust_sales", { count })}` : since}</span>
    </p>
  );
}
