// The browser-tab title ("Raiden Shogun cosplay — Cosmeo").
//   usePageTitle("Messages")  → "Messages — Cosmeo"
//   usePageTitle(null)        → leaves the title alone (e.g. while loading)
import { useEffect } from "react";

export const SITE_TITLE = "Cosmeo";
// The home page title: keep it the same as <title> in index.html, since Google
// reads the title the app sets once it runs.
export const HOME_TITLE = "Cosmeo — ქოსფლეის კოსტიუმები, პარიკები და ქირა";
// The same home title for visitors who chose English. Search engines never see
// it: the site always starts in Georgian (src/i18n.js).
export const HOME_TITLE_EN = "Cosmeo — cosplay costumes, wigs and rentals";

export function setPageTitle(title) {
  document.title = title ? `${title} — ${SITE_TITLE}` : HOME_TITLE;
}

export function setHomeTitle(language) {
  document.title = language === "en" ? HOME_TITLE_EN : HOME_TITLE;
}

export function usePageTitle(title) {
  useEffect(() => {
    if (title !== null && title !== undefined) setPageTitle(title);
  }, [title]);
}
