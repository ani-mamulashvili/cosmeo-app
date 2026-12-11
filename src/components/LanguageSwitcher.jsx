import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { requestLanguage, isSwitchingLanguage } from "@/lib/textDissolve";

// One small round button that shows the OTHER language and switches to it:
// "EN" while the site is in Georgian, "ქარ" while it is in English (owner's
// decision, polish list #2; the same button on phones and computers, C6).
// It takes the space of one icon button, so every header has room for it.
// "ქარ" uses Noto Sans Georgian (loaded in index.css): the site's main font
// (Nunito) has no Georgian letters. Georgian letters are lower and lighter
// than Latin capitals, so "ქარ" is set at 13px semibold and half a pixel
// lower to look the same size and weight as "EN" (12px semibold).
const LANGS = {
  ka: { label: "ქარ", aria: "ქართულად", labelClass: "font-georgian text-[13px] font-semibold relative top-[0.5px]" },
  en: { label: "EN", aria: "In English", labelClass: "text-[12px] font-semibold tracking-wide" },
};

/**
 * The words on the page dissolve into the new language (src/lib/textDissolve.js).
 * The latest tap always wins.
 */
export default function LanguageSwitcher() {
  const { i18n } = useTranslation();
  const current = i18n.language === "en" ? "en" : "ka";
  // The latest tapped language, right away (while the words are still changing).
  const [selected, setSelected] = useState(current);

  // Follow the latest tap made on any switch on the page…
  useEffect(() => {
    const follow = (e) => setSelected(e.detail);
    window.addEventListener("cosmeo:language-target", follow);
    return () => window.removeEventListener("cosmeo:language-target", follow);
  }, []);
  // …and the real language whenever no switch is running.
  useEffect(() => { if (!isSwitchingLanguage()) setSelected(current); }, [current]);

  const other = selected === "en" ? "ka" : "en";

  function switchLanguage() {
    localStorage.setItem("kosmeo_lang", other);
    requestLanguage(other, (next) => i18n.changeLanguage(next));
  }

  return (
    <button
      type="button"
      data-lang-switch
      data-testid="lang-switch"
      onClick={switchLanguage}
      aria-label={LANGS[other].aria}
      lang={other}
      className="press-dip h-[34px] min-w-[34px] px-2 rounded-full bg-muted flex items-center justify-center hover:bg-muted/70 shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
    >
      <span className={`block leading-none select-none text-foreground ${LANGS[other].labelClass}`}>
        {LANGS[other].label}
      </span>
    </button>
  );
}
