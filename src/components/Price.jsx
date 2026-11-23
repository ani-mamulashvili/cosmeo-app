import { useTranslation } from "react-i18next";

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
export function LariAdornment({ className = "" }) {
  const unit = useLariUnit();
  return (
    <span
      aria-hidden="true"
      className={`absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none ${unit === "GEL" ? "text-sm font-extrabold tracking-wide" : "font-georgian text-lg font-semibold"} ${className}`}
    >
      {unit}
    </span>
  );
}

// Plain text version, e.g. for messages and labels: "45 ლ" / "45 GEL".
export function formatLari(value, language, decimals = 0) {
  const n = Number(value);
  const text = Number.isFinite(n) ? n.toFixed(decimals) : String(value ?? "");
  return `${text} ${language === "en" ? "GEL" : "ლ"}`;
}

// <Price value={45} /> → 45 ლ. Renders nothing for an empty value.
export default function Price({ value, decimals = 0, className = "" }) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  const text = Number.isFinite(n) ? n.toFixed(decimals) : String(value);
  return (
    <span className={`whitespace-nowrap ${className}`}>
      {text}
      <LariMark />
    </span>
  );
}
