import { useTranslation } from "react-i18next";
import { lariAmount } from "../../shared/price.js";

// Prices across Cosmeo. Georgian: "45 ლ" (how Georgians usually write it),
// English: "45 GEL". The unit is a soft, slightly smaller mark after the
// number instead of the ₾ font symbol.

export function useLariUnit() {
  const { i18n } = useTranslation();
  return i18n.language === "en" ? "GEL" : "ლ";
}

const UNIT_CLASS = {
  "ლ": "font-georgian font-semibold text-[0.8em]",
  GEL: "font-extrabold text-[0.6em] tracking-wide",
};

// The unit mark on its own, sized relative to the surrounding text.
export function LariMark({ className = "" }) {
  const unit = useLariUnit();
  return <span className={`${UNIT_CLASS[unit]} ml-[0.22em] ${className}`}>{unit}</span>;
}

// For price inputs: the unit sits inside the box on the right ("45 ლ").
// Pair with right padding on the input (pr-14).
// suffix: e.g. "/ day" after the sign for rental prices.
export function LariAdornment({ className = "", suffix = null }) {
  const unit = useLariUnit();
  return (
    <span
      aria-hidden="true"
      className={`absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none ${unit === "GEL" ? "text-sm font-extrabold tracking-wide" : "font-georgian text-lg font-semibold"} ${className}`}
    >
      {unit}
      {suffix && <span className="ml-1 font-sans text-sm font-bold text-muted-foreground">{suffix}</span>}
    </span>
  );
}

// <Price value={45} /> → 45 ლ, <Price value={12.5} /> → 12.50 ლ (one rule with
// the link preview: shared/price.js, P17). Renders nothing for an empty value.
export default function Price({ value, className = "" }) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  const text = Number.isFinite(n) ? lariAmount(n) : String(value);
  return (
    <span className={`whitespace-nowrap ${className}`}>
      {text}
      <LariMark />
    </span>
  );
}
