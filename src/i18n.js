import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import en from "./locales/en/translation.json";
import ka from "./locales/ka/translation.json";

const savedLang = localStorage.getItem("kosmeo_lang") || "ka";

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
