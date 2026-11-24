import { Scissors, Store } from "lucide-react";
import { useTranslation } from "react-i18next";

// Small badge for costume makers and studios (account_type). Ordinary
// cosplayers show nothing.
export default function AccountTypeBadge({ type, className = "" }) {
  const { t } = useTranslation();
  if (type !== "maker" && type !== "studio") return null;
  const Icon = type === "maker" ? Scissors : Store;
  return (
    <span
      className={`inline-flex items-center gap-1 text-[10px] font-bold bg-secondary/10 text-secondary px-2 py-0.5 rounded-full whitespace-nowrap ${className}`}
      data-testid={`badge-${type}`}
    >
      <Icon className="h-3 w-3" />
      {t(`acct_${type}`)}
    </span>
  );
}
