import { useTranslation } from "react-i18next";
import { motion } from "framer-motion";

const SPRING = { type: "spring", damping: 22, stiffness: 300 };
const COLOR_ACTIVE   = "#ffffff";
const COLOR_INACTIVE = "hsl(260, 14%, 52%)";

// Georgian first, then English. Both halves have the SAME width, so the
// sliding bubble (exactly half of the pill) always sits evenly behind the
// active label. "ქარ" uses Noto Sans Georgian (loaded in index.css): the
// site's main font (Nunito) has no Georgian letters, and the system fallback
// drew them larger and lower than "EN".
const LANGS = [
  { code: "ka", label: "ქარ", aria: "ქართული", testId: "lang-btn-ka", labelClass: "font-georgian text-[11.5px] font-medium -translate-y-px" },
  { code: "en", label: "EN",  aria: "English", testId: "lang-btn-en", labelClass: "text-[12px] font-semibold tracking-wide" },
];

export default function LanguageSwitcher() {
  const { i18n } = useTranslation();
  const current = i18n.language === "en" ? "en" : "ka";
  const first = current === LANGS[0].code;

  function switchTo(lang) {
    if (lang === current) return;
    i18n.changeLanguage(lang);
    localStorage.setItem("kosmeo_lang", lang);
  }

  return (
    <div className="relative grid grid-cols-2 items-center bg-card/80 backdrop-blur-md rounded-full p-[3px] shadow-[0_1px_8px_rgba(124,58,237,0.12)] border border-border/30 shrink-0">
      <motion.div
        className="absolute inset-y-[3px] rounded-full bg-gradient-to-r from-primary to-secondary pointer-events-none z-0"
        animate={first ? { left: "3px", right: "50%" } : { left: "50%", right: "3px" }}
        transition={SPRING}
      />

      {LANGS.map((l) => (
        <button
          key={l.code}
          type="button"
          onClick={() => switchTo(l.code)}
          aria-pressed={current === l.code}
          aria-label={l.aria}
          className="relative z-10 h-[28px] w-[38px] max-[399px]:w-[34px] rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 flex items-center justify-center"
          data-testid={l.testId}
        >
          <motion.span
            className={`block leading-none select-none ${l.labelClass}`}
            animate={{ color: current === l.code ? COLOR_ACTIVE : COLOR_INACTIVE }}
            transition={SPRING}
          >
            {l.label}
          </motion.span>
        </button>
      ))}
    </div>
  );
}
