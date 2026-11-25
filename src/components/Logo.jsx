// The cosmeo logo (moon + wordmark). Tapping it always goes home: the
// marketplace home for members with access, the waitlist page otherwise.
import { Link } from "wouter";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/hooks/useAuth";
import { hasFullAccess } from "@/lib/access";
import BrandMark from "@/components/BrandMark";
import Wordmark from "@/components/Wordmark";

// The wordmark has no tall letters, so its height is the letters' x-height:
// h-[17px] looks like ~30px text.
const SIZES = {
  sm: { mark: "h-7 w-7", word: "h-[13px]", gap: "gap-1.5" },
  md: { mark: "h-9 w-9", word: "h-[17px]", gap: "gap-2" },
  lg: { mark: "h-11 w-11", word: "h-[21px]", gap: "gap-2.5" },
};

export default function Logo({ size = "md", showWord = true, tone = "brand", className = "" }) {
  const { t } = useTranslation();
  const { user, waitlistEnabled } = useAuth();
  const home = hasFullAccess(user, waitlistEnabled) ? "/home" : "/";
  const s = SIZES[size] || SIZES.md;
  return (
    <Link href={home} aria-label={t("logo_home")} data-testid="logo-home"
      className={`inline-flex items-center ${s.gap} shrink-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${className}`}>
      <BrandMark className={`${s.mark} shrink-0`} title={null} />
      {showWord && <Wordmark className={s.word} tone={tone} title={null} />}
    </Link>
  );
}
