import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import en from "./locales/en/translation.json";
import ka from "./locales/ka/translation.json";

// Storage can be blocked (some in-app browsers, strict privacy modes): then
// simply start in Georgian instead of crashing before the first screen.
let savedLang = "ka";
try { savedLang = localStorage.getItem("kosmeo_lang") || "ka"; } catch { /* keep Georgian */ }

i18n
  .use(initReactI18next)
  .init({
    resources: {
      en: { translation: en },
      ka: { translation: ka },
    },
    lng: savedLang,
    fallbackLng: "en",
    interpolation: { escapeValue: false },
  });

// Keep <html lang> in step with the chosen language (screen readers, the
// browser's translate offer, the right Georgian font fallback).
document.documentElement.lang = i18n.language;
i18n.on("languageChanged", (lng) => { document.documentElement.lang = lng; });

export default i18n;
