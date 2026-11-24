import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

// Cloudflare Turnstile — the free "I'm human" check on sign-up. Most visitors
// never have to click anything. The script loads only on pages that show the
// check, and only when the site key is set up (see /api/config).
const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let scriptPromise = null;

function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  scriptPromise ||= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("Turnstile unavailable")));
    script.onerror = () => {
      scriptPromise = null; // allow a retry on the next visit to the page
      reject(new Error("Turnstile failed to load"));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

// onToken(token | null): called with a fresh token, or null when it expires or fails.
// ref.reset(): asks for a new token (each token works for one sign-up attempt).
const HumanCheck = forwardRef(function HumanCheck({ siteKey, onToken, dark = false }, ref) {
  const box = useRef(null);
  const widgetId = useRef(null);
  const tokenCallback = useRef(onToken);
  tokenCallback.current = onToken;

  useImperativeHandle(ref, () => ({
    reset() {
      tokenCallback.current(null);
      if (widgetId.current != null) window.turnstile?.reset(widgetId.current);
    },
  }), []);

  useEffect(() => {
    let cancelled = false;
    loadTurnstile()
      .then((turnstile) => {
        if (cancelled || !box.current) return;
        widgetId.current = turnstile.render(box.current, {
          sitekey: siteKey,
          theme: dark ? "dark" : "light",
          size: "flexible",
          callback: (token) => tokenCallback.current(token),
          "expired-callback": () => tokenCallback.current(null),
          "error-callback": () => tokenCallback.current(null),
        });
      })
      .catch(() => tokenCallback.current(null));
    return () => {
      cancelled = true;
      if (widgetId.current != null) {
        try { window.turnstile?.remove(widgetId.current); } catch { /* already gone */ }
        widgetId.current = null;
      }
    };
  }, [siteKey, dark]);

  return <div ref={box} className="w-full min-h-[65px]" data-testid="human-check" />;
});

export default HumanCheck;
