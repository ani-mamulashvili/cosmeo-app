import { useCallback } from "react";
import { useLocation } from "wouter";
import { canGoBackInApp } from "@/lib/navHistory";

// What every "back" arrow does (C24): go back one page inside Cosmeo, or,
// when this page was opened from outside (a shared link, a bookmark), go to
// `fallback` instead of leaving the site. Pages used to check
// window.history.length, which also counts pages of other sites.
export function useGoBack(fallback = "/home") {
  const [, setLocation] = useLocation();
  return useCallback(() => {
    if (canGoBackInApp()) window.history.back();
    else setLocation(fallback);
  }, [fallback, setLocation]);
}
