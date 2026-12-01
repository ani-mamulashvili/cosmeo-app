import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { requestLanguage, isSwitchingLanguage, BUBBLE_MS } from "@/lib/textDissolve";

// Georgian first, then English. Both halves have the SAME width, so the
// sliding bubble (exactly half of the pill) always sits evenly behind the
// active label. "ქარ" uses Noto Sans Georgian (loaded in index.css): the
// site's main font (Nunito) has no Georgian letters. Georgian letters are
// lower and lighter than Latin capitals, so "ქარ" is set at 13px semibold and
// half a pixel lower to look the same size and weight as "EN" (12px semibold).
const LANGS = [
  { code: "ka", label: "ქარ", aria: "ქართული", testId: "lang-btn-ka", labelClass: "font-georgian text-[13px] font-semibold relative top-[0.5px]" },
  { code: "en", label: "EN",  aria: "English", testId: "lang-btn-en", labelClass: "text-[12px] font-semibold tracking-wide" },
];

/**
 * Language pill, "soft dissolve": the bubble glides to the chosen language
 * the moment you tap (GPU transform), lifted a little while it travels, and
 * the words on the page dissolve into the new language, landing together
 * with the bubble (src/lib/textDissolve.js). The latest tap always wins.
 */
export default function LanguageSwitcher() {
  const { i18n } = useTranslation();
  const current = i18n.language === "en" ? "en" : "ka";
  // What the pill shows: the latest tapped language, right away.
  const [selected, setSelected] = useState(current);
  const [moving, setMoving] = useState(false);
  const timer = useRef(0);

  // Follow the latest tap made on any switch on the page…
  useEffect(() => {
    const follow = (e) => {
      setSelected(e.detail);
      setMoving(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setMoving(false), BUBBLE_MS);
    };
    window.addEventListener("cosmeo:language-target", follow);
    return () => {
      window.removeEventListener("cosmeo:language-target", follow);
      clearTimeout(timer.current);
    };
  }, []);
  // …and the real language whenever no switch is running.
  useEffect(() => { if (!isSwitchingLanguage()) setSelected(current); }, [current]);

  function switchTo(lang) {
    if (lang === selected) return;
    localStorage.setItem("kosmeo_lang", lang);
    requestLanguage(lang, (next) => i18n.changeLanguage(next));
  }

  const second = selected === LANGS[1].code;

  return (
    <div
      data-lang-switch
      className="relative grid grid-cols-2 items-center bg-card/80 backdrop-blur-md rounded-full p-[3px] shadow-[0_2px_10px_hsl(var(--lavender)/0.25)] border border-border/30 shrink-0"
    >
      {/* The bubble: exactly half the pill, moved with transform only
          (340 ms = BUBBLE_MS). Its raised shadow is a separate layer that fades
          in while it travels. */}
      <span
        aria-hidden="true"
        className="absolute left-[3px] top-[3px] bottom-[3px] w-[calc(50%-3px)] rounded-full bg-[hsl(var(--lavender))] shadow-[0_3px_12px_hsl(var(--lavender)/0.35)] dark:shadow-none pointer-events-none z-0 lang-bubble"
        style={{ transform: second ? "translateX(100%)" : "translateX(0)" }}
      >
        <span
          className={`absolute inset-0 rounded-full shadow-[0_8px_18px_-4px_hsl(var(--lavender-ink)/0.45)] transition-opacity duration-300 ${moving ? "opacity-100" : "opacity-0"}`}
        />
      </span>

      {LANGS.map((l) => {
        const active = selected === l.code;
        return (
          <button
            key={l.code}
            type="button"
            onClick={() => switchTo(l.code)}
            aria-pressed={active}
            aria-label={l.aria}
            className="relative z-10 h-[28px] w-[38px] max-[399px]:w-[34px] rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 flex items-center justify-center"
            data-testid={l.testId}
          >
            {/* Active: deep navy on the pastel bubble; inactive: readable grey. */}
            <span
              className={`block leading-none select-none transition-colors duration-200 ${l.labelClass} ${
                active ? "text-on-pastel" : "text-muted-foreground"
              }`}
            >
              {l.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
