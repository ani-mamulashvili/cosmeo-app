// The browser-tab title ("Raiden Shogun cosplay — Cosmeo").
//   usePageTitle("Messages")  → "Messages — Cosmeo"
//   usePageTitle(null)        → leaves the title alone (e.g. while loading)
import { useEffect } from "react";

export const SITE_TITLE = "Cosmeo";

export function setPageTitle(title) {
  document.title = title ? `${title} — ${SITE_TITLE}` : `${SITE_TITLE} — ქოსფლეის მარკეტპლეისი`;
}

export function usePageTitle(title) {
  useEffect(() => {
    if (title !== null && title !== undefined) setPageTitle(title);
  }, [title]);
}
