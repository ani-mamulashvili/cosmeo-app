// "@cosmeo.shop" with the Instagram icon, opening Cosmeo's Instagram in a new
// tab. Used at the bottom of the waitlist, sign-in and Terms pages. The handle
// lives in src/lib/contact.js.
import { Instagram } from "lucide-react";
import { useTranslation } from "react-i18next";
import { INSTAGRAM_HANDLE, INSTAGRAM_URL } from "@/lib/contact";

export default function InstagramLink({ className = "", style }) {
  const { t } = useTranslation();
  return (
    <a
      href={INSTAGRAM_URL}
      target="_blank"
      rel="noopener noreferrer me"
      aria-label={t("follow_instagram", { handle: INSTAGRAM_HANDLE })}
      className={`inline-flex items-center gap-1.5 font-semibold underline-offset-4 hover:underline ${className}`}
      style={style}
      data-testid="link-instagram"
    >
      <Instagram className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      @{INSTAGRAM_HANDLE}
    </a>
  );
}
