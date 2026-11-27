// The browser-tab title ("Raiden Shogun cosplay — Cosmeo").
//   usePageTitle("Messages")  → "Messages — Cosmeo"
//   usePageTitle(null)        → leaves the title alone (e.g. while loading)
import { useEffect } from "react";

export const SITE_TITLE = "Cosmeo";
// The home page title: keep it the same as <title> in index.html, since Google
// reads the title the app sets once it runs.
export const HOME_TITLE = "Cosmeo — ქოსფლეის კოსტიუმები, პარიკები და ქირა";

export function setPageTitle(title) {
  document.title = title ? `${title} — ${SITE_TITLE}` : HOME_TITLE;
}

export function usePageTitle(title) {
  useEffect(() => {
    if (title !== null && title !== undefined) setPageTitle(title);
  }, [title]);
}
