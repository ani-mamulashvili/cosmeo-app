import { createContext, useState, useEffect, useCallback, useRef } from "react";
import { api } from "@/lib/api";
import { INVITE_CODE_KEY } from "@/lib/inviteSession";

export const AuthContext = createContext(null);

const TOKEN_KEY = "kosmeo_token";
// "admin" while the stored token came from the admin gate (8-hour admin
// session); absent for an ordinary session. Only used to pick the right UI
// and logout call; the server enforces admin access on every request.
const SCOPE_KEY = "kosmeo_session_scope";

function storeSession(token, scope) {
  localStorage.setItem(TOKEN_KEY, token);
  if (scope === "admin") localStorage.setItem(SCOPE_KEY, "admin");
  else localStorage.removeItem(SCOPE_KEY);
}

function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(SCOPE_KEY);
}

function readIsAdminSession() {
  try {
    return localStorage.getItem(SCOPE_KEY) === "admin" && !!localStorage.getItem(TOKEN_KEY);
  } catch {
    return false;
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isAdminSession, setIsAdminSession] = useState(readIsAdminSession);
  // Whether the invite-only waitlist gate is currently enforced at all.
  // Defaults to true (fail closed) until /api/config resolves; flip
  // PUBLIC_LAUNCH=true server-side at launch to turn this false for everyone.
  const [waitlistEnabled, setWaitlistEnabled] = useState(true);
  // Tracks whether /api/config has resolved (success or failure) at least
  // once. WaitlistGate must wait on this too — otherwise a direct deep link
  // (e.g. /item/42) mounts with the fail-closed waitlistEnabled=true default
  // and bounces a fully-public visitor to "/" before the real flag (false)
  // arrives, only to redirect again once it does. Two client-side redirects
  // for what should be a single page load.
  const [configLoaded, setConfigLoaded] = useState(false);
  // Public key for the "I'm human" check on sign-up; null when not set up.
  const [turnstileSiteKey, setTurnstileSiteKey] = useState(null);
  // Paid extras: { enabled: false } until payments are switched on server-side.
  const [payments, setPayments] = useState({ enabled: false });

  useEffect(() => {
    fetch("/api/config")
      .then(r => r.json())
      .then(cfg => {
        setWaitlistEnabled(cfg.waitlistEnabled !== false);
        setTurnstileSiteKey(typeof cfg.turnstileSiteKey === "string" ? cfg.turnstileSiteKey : null);
        if (cfg.payments?.enabled) setPayments(cfg.payments);
      })
      .catch(() => {}) // keep the safe default (gate enforced) on failure
      .finally(() => setConfigLoaded(true));
  }, []);

  const lastFetchRef = useRef(0);
  const fetchMe = useCallback(async () => {
    let token = null;
    try { token = localStorage.getItem(TOKEN_KEY); } catch { /* storage blocked: signed out */ }
    if (!token) {
      setIsAdminSession(false);
      setLoading(false);
      return;
    }
    lastFetchRef.current = Date.now();
    try {
      const me = await api.auth.me();
      setUser(me);
      setIsAdminSession(readIsAdminSession());
    } catch (err) {
      // Only a 401 means the session is really over (expired, revoked, the
      // 8-hour admin session ran out, account deleted). A dropped connection,
      // a server hiccup or a rate limit must NOT sign anyone out: keep the
      // token (and the user, if already loaded) and try again later.
      if (err?.status === 401) {
        clearSession();
        setUser(null);
        setIsAdminSession(false);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMe();
  }, [fetchMe]);

  // Re-sync user silently whenever the tab regains focus so that actions
  // performed in another tab (e.g. email verification, avatar change) are
  // reflected without a full page reload — at most once a minute.
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === "visible" && Date.now() - lastFetchRef.current > 60_000) fetchMe();
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => document.removeEventListener("visibilitychange", handleVisibility);
  }, [fetchMe]);

  const login = async (email, password) => {
    const { user: u, token } = await api.auth.login({ email, password });
    storeSession(token, "user");
    setIsAdminSession(false);
    setUser(u);
    return u;
  };

  // The hidden admin gate (/secret-admin-gate). The server issues a token only
  // to a full admin; any refusal throws with a generic message.
  const adminLogin = async (email, password) => {
    const { user: u, token } = await api.auth.adminLogin({ email, password });
    storeSession(token, "admin");
    setIsAdminSession(true);
    setUser(u);
    return u;
  };

  const register = async (username, email, password, turnstileToken) => {
    const inviteCode = sessionStorage.getItem(INVITE_CODE_KEY) || undefined;
    const { user: u, token } = await api.auth.register({ username, email, password, inviteCode, turnstileToken });
    sessionStorage.removeItem(INVITE_CODE_KEY);
    storeSession(token, "user");
    setIsAdminSession(false);
    setUser(u);
    return u;
  };

  // { everywhere: true } = "Log out on all devices" (awaited, so a failure can
  // be shown); a normal logout ends this login on the server too.
  const logout = async ({ everywhere = false } = {}) => {
    if (everywhere) {
      await api.auth.logoutAll();
    } else {
      // An admin session ends every token of the account; a member's logout
      // ends just this one. The request takes its token synchronously, so
      // the local session can be cleared right away; a network failure is
      // ignored (the token still expires on its own).
      (readIsAdminSession() ? api.auth.adminLogout() : api.auth.logout()).catch(() => {});
    }
    clearSession();
    setIsAdminSession(false);
    setUser(null);
  };

  // Permanent, self-service deletion. The backend anonymizes/deactivates
  // everything server-side; on success we just clear the local session the
  // same way logout() does so the caller can redirect to the homepage.
  const deleteAccount = async (confirmation, adminConfirmation) => {
    await api.auth.deleteAccount({ confirmation, adminConfirmation });
    clearSession();
    setIsAdminSession(false);
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, adminLogin, isAdminSession, register, logout, deleteAccount, setUser, waitlistEnabled, configLoaded, turnstileSiteKey, payments }}>
      {children}
    </AuthContext.Provider>
  );
}
