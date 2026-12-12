import { Switch, Route, useLocation, Link } from "wouter";
import { useEffect, useLayoutEffect, useRef, lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import { motion } from "framer-motion";
import { SETTLE } from "@/lib/motion";
import { Toaster } from "@/components/ui/toaster";
import BottomNav from "@/components/BottomNav";
import UnreadBadge from "@/components/UnreadBadge";
import { MAIN_NAV, isNavActive } from "@/lib/mainNav";
import { useUnreadMessages } from "@/hooks/useUnreadMessages";
import WaitlistLanding from "@/pages/info/WaitlistLanding";
import { INVITE_CODE_KEY } from "@/lib/inviteSession";
import { setPageTitle, setHomeTitle, usePageTitle } from "@/hooks/usePageTitle";
import { AuthProvider } from "@/context/AuthContext";
import { useAuth } from "@/hooks/useAuth";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import ThemeToggle from "@/components/ThemeToggle";
import NotificationBell from "@/components/NotificationBell";
import RestrictedScreen from "@/components/RestrictedScreen";
import Logo from "@/components/Logo";
import ErrorBoundary from "@/components/ErrorBoundary";
import { notePageView } from "@/lib/navHistory";
import { hasFullAccess } from "@/lib/access";

// Pages load on demand: visitors only download the page they open. The landing
// page (WaitlistLanding) stays in the main file so the first screen is instant.
const Home = lazy(() => import("@/pages/marketplace/Home"));
const Browse = lazy(() => import("@/pages/marketplace/Browse"));
const ItemDetail = lazy(() => import("@/pages/marketplace/ItemDetail"));
const SellerPage = lazy(() => import("@/pages/marketplace/SellerPage"));
const PaymentResult = lazy(() => import("@/pages/account/PaymentResult"));
const Sell = lazy(() => import("@/pages/marketplace/Sell"));
const Messages = lazy(() => import("@/pages/messages/Messages"));
const Profile = lazy(() => import("@/pages/account/Profile"));
const Wishlist = lazy(() => import("@/pages/marketplace/Wishlist"));
const Login = lazy(() => import("@/pages/auth/Login"));
const AdminLogin = lazy(() => import("@/pages/admin/AdminLogin"));
const Register = lazy(() => import("@/pages/auth/Register"));
const Onboarding = lazy(() => import("@/pages/auth/Onboarding"));
const ForgotPassword = lazy(() => import("@/pages/auth/ForgotPassword"));
const ResetPassword = lazy(() => import("@/pages/auth/ResetPassword"));
const VerifyEmail = lazy(() => import("@/pages/auth/VerifyEmail"));
const Settings = lazy(() => import("@/pages/account/Settings"));
const Chat = lazy(() => import("@/pages/messages/Chat"));
const TermsAndSafety = lazy(() => import("@/pages/info/TermsAndSafety"));
const AdminDashboard = lazy(() => import("@/pages/admin/AdminDashboard"));
const Invite = lazy(() => import("@/pages/auth/Invite"));
const Events = lazy(() => import("@/pages/events/Events"));
const EventDetail = lazy(() => import("@/pages/events/EventDetail"));

// After the first page has loaded, fetch the most-used pages in the background
// so moving between them still feels instant.
const PREFETCH = [() => import("@/pages/marketplace/Home"), () => import("@/pages/auth/Login"), () => import("@/pages/marketplace/Browse"), () => import("@/pages/marketplace/ItemDetail")];
function usePrefetchPages() {
  useEffect(() => {
    const run = () => PREFETCH.forEach((load) => load().catch(() => {}));
    if ("requestIdleCallback" in window) {
      const id = window.requestIdleCallback(run, { timeout: 4000 });
      return () => window.cancelIdleCallback(id);
    }
    const t = setTimeout(run, 2500);
    return () => clearTimeout(t);
  }, []);
}

// Shown for the split second while a page file is downloading.
function PageLoader() {
  return (
    <div className="flex h-full min-h-[50vh] items-center justify-center" role="status" aria-live="polite">
      <span className="h-7 w-7 rounded-full border-[3px] border-primary/25 border-t-primary animate-spin" />
    </div>
  );
}

// Secret admin login path — not linked anywhere public.
export const ADMIN_LOGIN_PATH = "/secret-admin-gate";

// Routes that hide everything (login / register / etc.), including the
// secret admin login gate — it reuses the same <Login> page and must get
// the same chrome-free treatment (no DesktopNav/BottomNav/header).
const AUTH_ROUTES = ["/login", "/register", "/forgot-password", "/reset-password", "/verify-email", "/invite", ADMIN_LOGIN_PATH];

// Routes that unauthenticated visitors may access without being bounced to the
// waitlist landing. Authenticated users (any role) bypass this list entirely.
// NOTE: "/login" and "/register" are intentionally NOT in this list — the
// site must feel completely closed until someone has come through a valid
// invite link. See isAuthRoutePublic() below for how those two are gated.
const WAITLIST_PUBLIC = [
  "/",
  // Existing members must always be able to sign back in (sessions expire
  // after 30 days, and logging out lands here). Only /register stays
  // invite-gated — an account still needs an invite to get VIP access.
  "/login",
  ADMIN_LOGIN_PATH,
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/terms",
  "/invite",   // reusable invite link (/invite/COSMEOBETA) — grants VIP on signup
];

// /login and /register are only reachable by visitors who landed via a valid
// /invite/:code link (Invite.jsx stashes INVITE_CODE_KEY in sessionStorage
// only when the backend confirms the code is active). Anyone else hitting
// these URLs directly — the whole point of this gate — gets bounced to the
// waitlist landing instead of seeing a real sign-in/sign-up form.
function hasInviteSession() {
  try {
    return !!sessionStorage.getItem(INVITE_CODE_KEY);
  } catch {
    return false;
  }
}

function isAuthRoutePublic(location) {
  const isRegister = location === "/register" || location.startsWith("/register/");
  return isRegister && hasInviteSession();
}

// Onboarding gets its own full-screen desktop layout — no DesktopNav, but
// the shell should expand to full width on desktop (not stay phone-framed).
const ONBOARDING_ROUTES = ["/onboarding"];

// Routes that additionally hide the bottom tab bar (but NOT the desktop nav)
// "/" is the waitlist landing — it's a standalone pre-auth page, no bottom nav.
// Browser-tab titles: address prefix → text key ("Messages — Cosmeo").
const PAGE_TITLE_KEYS = [
  // Messages: "nav_messages_short" (in Georgian "messages" is the same word as Notifications).
  ["/home", "home"], ["/browse", "browse"], ["/sell", "listAnItem"], ["/messages", "nav_messages_short"],
  ["/chat", "nav_messages_short"], ["/profile", "profile"], ["/wishlist", "wl_title"], ["/settings", "editProfile"],
  ["/terms", "tos_pageTitle"], ["/login", "signIn"], ["/register", "createAccountBtn"], ["/admin", "adminPanel"], ["/events", "events_title"],
  ["/forgot-password", "passwordResetBadge"], ["/reset-password", "passwordResetBadge"], ["/verify-email", "ve_loading_badge"],
  [ADMIN_LOGIN_PATH, "al_badge"], ["/onboarding", "getStarted"],
];
// Pages that set their own title once they know what they show (the item's
// title, @name, the event; or "not found"). The unknown-address page
// (NotFound) sets its own too.
const OWN_TITLE_PREFIXES = ["/item/", "/u/", "/events/", "/payment/"];

// The one list of pages without the phone tab bar (BottomNav has none of its
// own). "/sell" is a prefix: it covers a new listing and editing one (C2).
const HIDE_BOTTOM_NAV_EXTRA = ["/chat/", "/terms", "/item/", "/sell", "/admin", "/"];

// Routes where the page renders its own LanguageSwitcher — suppress the
// floating mobile one to avoid duplication.  Prefix-matched for /settings/*.
// /chat is also listed here so the floating switcher is never shown inside chat.
// "/home" owns a lang switcher the same way "/" did before the waitlist split.
const OWN_LANG_ROUTES = ["/", "/home", "/sell", "/browse", "/messages", "/profile", "/wishlist", "/settings", "/terms", "/item", "/chat", "/admin", "/u", "/events"];

// Routes that render a fully standalone page (own header/chrome) — the
// global desktop nav and phone-frame shell must not wrap these.
const STANDALONE_ROUTES = [];

function ownsLangSwitcher(location) {
  return OWN_LANG_ROUTES.some((r) => {
    if (r === "/") return location === "/";
    return location === r || location.startsWith(r + "/");
  });
}

function ProtectedRoute({ component: Component, ...rest }) {
  const { user, loading, waitlistEnabled } = useAuth();
  const [, setLocation] = useLocation();
  const fullAccess = hasFullAccess(user, waitlistEnabled);

  useEffect(() => {
    // Unauthenticated or still-on-the-waitlist → back to waitlist landing, not /login
    if (!loading && !fullAccess) setLocation("/");
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs only when the listed values change (intentional)
  }, [loading, fullAccess]);

  if (loading) return null;
  if (!fullAccess) return null;
  return <Component {...rest} />;
}

// /admin needs an admin account signed in through the admin gate (an
// admin-scoped session). Anyone else goes to the gate — not to "/", which
// would forward full-access users on to /home. The server re-checks admin
// rights on every /api/admin request; this only picks the right screen.
function AdminRoute({ component: Component, ...rest }) {
  const { user, loading, isAdminSession } = useAuth();
  const [, setLocation] = useLocation();
  const allowed = Boolean(user?.is_admin && isAdminSession);

  useEffect(() => {
    if (!loading && !allowed) setLocation(ADMIN_LOGIN_PATH);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs only when the listed values change (intentional)
  }, [loading, allowed]);

  if (loading || !allowed) return null;
  return <Component {...rest} />;
}

function OnboardingGuard() {
  // OnboardingGuard no longer redirects from "/" — that route now shows the
  // waitlist landing page for unauthenticated visitors. Onboarding is still
  // reachable directly at "/onboarding" (e.g. from the Register flow).
  return null;
}

// Gate: redirect visitors without full access away from private routes.
// VIP/ADMIN users pass through freely. WAITLIST users (default for every
// normal signup) are bounced back to the landing page just like guests —
// only an invite link (or an admin flipping their status) lifts that.
// The secret admin path stays whitelisted unconditionally; /login and
// /register are only reachable after a valid /invite/:code visit this
// session (see isAuthRoutePublic) so the site stays closed until invited.
function WaitlistGate() {
  const { user, loading, waitlistEnabled, configLoaded } = useAuth();
  const [location, setLocation] = useLocation();

  useEffect(() => {
    if (loading || !configLoaded || hasFullAccess(user, waitlistEnabled)) return;
    const isPublic = WAITLIST_PUBLIC.some(r =>
      r === "/" ? location === "/" : location === r || location.startsWith(r + "/")
    ) || isAuthRoutePublic(location);
    if (!isPublic) setLocation("/");
  // configLoaded must be a dependency: for a guest, auth finishes loading
  // before /api/config does, so without it the redirect never re-runs and a
  // deep link like /home stays open (showing empty pages and 401 errors).
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs only when the listed values change (intentional)
  }, [loading, configLoaded, user, waitlistEnabled, location]);

  return null;
}

// "/" — show WaitlistLanding immediately (prevents blank-screen flash).
// If auth resolves to a user with full access, redirect them to /home right away.
// A logged-in WAITLIST user simply sees the same landing page as a guest.
function RootRoute() {
  const { user, loading, waitlistEnabled } = useAuth();
  const [, setLocation] = useLocation();
  const fullAccess = hasFullAccess(user, waitlistEnabled);

  useEffect(() => {
    if (!loading && fullAccess) setLocation("/home");
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs only when the listed values change (intentional)
  }, [loading, fullAccess]);

  // Render the landing page straight away — it's the correct default for
  // guests and WAITLIST users alike. The effect above redirects VIP/ADMIN
  // sessions with no visible flash.
  if (fullAccess) return null;
  return <WaitlistLanding />;
}

// Unknown address: a friendly "page not found" with a way back.
function NotFound() {
  const { t } = useTranslation();
  usePageTitle(t("nf_page_title"));
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
      <p className="text-5xl font-black text-primary/30">404</p>
      <p className="text-lg font-black text-foreground">{t("nf_title")}</p>
      <p className="text-sm font-medium text-muted-foreground">{t("nf_body")}</p>
      <Link href="/home" className="mt-2 rounded-2xl bg-primary/10 px-5 py-2.5 text-sm font-bold text-primary hover:bg-primary/20">
        {t("nf_home")}
      </Link>
    </div>
  );
}

// ── Desktop top navigation bar ────────────────────────────────────────────────
// Visible on md+ screens for every non-auth route (including /terms).
function DesktopNav({ unread = 0 }) {
  const [location] = useLocation();
  const { user, isAdminSession } = useAuth();
  const { t } = useTranslation();

  // The same pages and order as the phone tab bar (src/lib/mainNav.js, C4).
  const links = [
    ...MAIN_NAV,
    // Only during an admin session (signed in through the admin gate).
    ...(user?.is_admin && isAdminSession ? [{ href: "/admin", labelKey: "adminPanel", testId: "nav-admin" }] : []),
  ];

  return (
    // Georgian labels are long: on mid-size screens (e.g. 1024px, admin with one
    // extra link) the spacing tightens and nothing wraps or pushes the avatar off.
    <header className="hidden md:flex fixed top-0 left-0 right-0 z-[80] h-16 items-center gap-4 xl:gap-8 px-4 xl:px-8 bg-card/95 backdrop-blur-xl border-b border-border/20"
      style={{ boxShadow: "0 2px 16px rgba(93,77,186,0.07)" }}
    >
      <Logo size="md" />

      <nav data-lang-fade data-testid="desktop-nav" className="flex items-center gap-3 xl:gap-6 flex-1 min-w-0 overflow-x-auto no-scrollbar">
        {links.map(l => {
          const isActive = isNavActive(l.href, location, l.alsoActiveOn);
          return (
            <Link
              key={l.href}
              href={l.href}
              data-testid={l.testId && `desktop-${l.testId}`}
              aria-current={isActive ? "page" : undefined}
              className={`relative shrink-0 whitespace-nowrap py-2 text-[13px] xl:text-sm font-bold transition-[color,transform] duration-200 ease-out hover:-translate-y-px motion-reduce:hover:translate-y-0 ${
                isActive ? "text-primary" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                {t(l.labelKey)}
                {l.unread && <UnreadBadge count={unread} />}
              </span>
              {/* One underline that slides to the active link. */}
              {isActive && (
                <motion.span
                  layoutId="desktop-nav-underline"
                  transition={SETTLE}
                  className="absolute left-0 right-0 bottom-0.5 h-[2px] rounded-full bg-primary"
                  aria-hidden="true"
                />
              )}
            </Link>
          );
        })}
      </nav>

      <div className="flex items-center gap-2 xl:gap-4 shrink-0">
        {/* Language, day/night, bell, avatar (C6). Phones have day/night on the
            profile page instead (owner's decision: the header stays short there). */}
        <LanguageSwitcher />
        <ThemeToggle />
        {user && <NotificationBell />}
        {user ? (
          <Link href="/profile" aria-label={t("profile")} data-testid="desktop-nav-avatar">
            <div className="h-9 w-9 rounded-full btn-lavender flex items-center justify-center font-black text-sm cursor-pointer hover:opacity-90 transition-opacity overflow-hidden">
              {/* Profile picture when there is one (updates right after Settings → Save), else the first letter */}
              {user.avatar_url ? (
                <img src={user.avatar_url} alt={user.username} className="h-9 w-9 rounded-full object-cover" />
              ) : (
                user.username?.charAt(0).toUpperCase()
              )}
            </div>
          </Link>
        ) : (
          <Link href="/login">
            <button className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-sm font-bold hover:bg-primary/90 transition-colors">
              {t("signIn")}
            </button>
          </Link>
        )}
      </div>
    </header>
  );
}

function AppShell() {
  usePrefetchPages();
  const [location] = useLocation();
  const { user } = useAuth();
  // One unread-messages check for both menus (C5).
  const unread = useUnreadMessages();
  const { t, i18n } = useTranslation();

  // Auth routes hide everything (desktop nav, bottom nav, floating lang switcher).
  const isAuthRoute = AUTH_ROUTES.some(r => location.startsWith(r));
  const isOnboardingRoute = ONBOARDING_ROUTES.some(r => location.startsWith(r));
  // "/" is the waitlist landing — full-bleed standalone page, suppress all chrome.
  const isWaitlist = location === "/";

  // Some non-auth routes also hide the bottom nav (chat, terms). "/" must match
  // exactly: every address starts with "/", so a prefix match hid the bar everywhere.
  const hideBottomNav = isAuthRoute || isOnboardingRoute || HIDE_BOTTOM_NAV_EXTRA.some(r => (r === "/" ? location === "/" : location.startsWith(r)));

  // Browser-tab title for each page, in the chosen language (B8).
  useEffect(() => {
    if (OWN_TITLE_PREFIXES.some((p) => location.startsWith(p))) return;
    if (location === "/" || location.startsWith("/invite/")) { setHomeTitle(i18n.language); return; }
    // Editing a listing (/sell/12) is not "List an Item".
    const key = location.startsWith("/sell/")
      ? "sl_edit_title"
      : PAGE_TITLE_KEYS.find(([prefix]) => location === prefix || location.startsWith(prefix + "/"))?.[1];
    // No key = an unknown address: NotFound sets "Page not found" itself.
    if (key) setPageTitle(t(key));
  }, [location, t, i18n.language]);

  // Show the floating mobile LanguageSwitcher only when the current page does
  // NOT provide its own (and we're not on an auth/onboarding page).
  const isStandaloneRoute = STANDALONE_ROUTES.some(r => location.startsWith(r));

  const showMobileFloatLang = !isAuthRoute && !isOnboardingRoute && !isStandaloneRoute && !ownsLangSwitcher(location);

  // Reset the mobile scroll container to the top on every route change.
  const scrollRef = useRef(null);
  useLayoutEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    notePageView(); // for "back" buttons (src/lib/navHistory.js)
  }, [location]);

  // Banned/suspended accounts are locked out of the entire app, on every
  // route, the instant their session reports is_banned — no partial browsing.
  // This check runs after all hooks above so hook order stays stable across
  // the user object changing from null -> banned -> unbanned.
  if (user?.is_banned) return <RestrictedScreen />;

  return (
    <div className="flex justify-center bg-background min-h-[100dvh] w-full">
      {/* Desktop nav — hidden on auth/onboarding/standalone/waitlist routes */}
      {!isAuthRoute && !isOnboardingRoute && !isStandaloneRoute && !isWaitlist && <DesktopNav unread={unread} />}

      <div className={[
        "flex flex-col w-full relative bg-background",
        !isStandaloneRoute && !isWaitlist && "max-w-[430px] h-[100dvh] overflow-hidden border-x border-border/30 shadow-2xl",
        // Non-auth app pages: expand + add top padding for the fixed DesktopNav
        !isAuthRoute && !isOnboardingRoute && !isStandaloneRoute && !isWaitlist && "md:max-w-none md:h-auto md:min-h-[100dvh] md:overflow-visible md:border-x-0 md:shadow-none md:pt-16",
        // Auth + onboarding pages: expand but no top padding (they own their layout)
        (isAuthRoute || isOnboardingRoute) && !isStandaloneRoute && "md:max-w-none md:h-auto md:min-h-[100dvh] md:overflow-visible md:border-x-0 md:shadow-none",
        // Waitlist landing: full-bleed, no phone frame, no chrome
        isWaitlist && "w-full h-[100dvh] overflow-hidden md:max-w-none md:border-x-0 md:shadow-none",
        // Standalone pages (own full-bleed layout/header) — no phone frame, no padding at any size
        isStandaloneRoute && "w-full h-auto min-h-[100dvh] overflow-visible",
      ].filter(Boolean).join(" ")}>
        <OnboardingGuard />
        <WaitlistGate />

        {showMobileFloatLang && (
          <div className="md:hidden absolute top-3 right-3 z-[60] min-h-[44px] flex items-center">
            <LanguageSwitcher />
          </div>
        )}

        {/* data-scroll-container is used by pages (e.g. TermsAndSafety) that
            need to read or restore the mobile scroll position. */}
        <div
          ref={scrollRef}
          data-scroll-container
          data-lang-fade
          className={[
            "flex-1 overflow-y-auto no-scrollbar relative z-0",
            !hideBottomNav && "pb-20",
            !isAuthRoute && !isStandaloneRoute && "md:overflow-visible md:pb-0",
            isStandaloneRoute && "overflow-visible pb-0",
          ].filter(Boolean).join(" ")}
        >
          {/* A page error shows "Something went wrong" instead of a blank screen. */}
          <ErrorBoundary resetKey={location}>
          <Suspense fallback={<PageLoader />}>
          <Switch>
            <Route path="/" component={RootRoute} />
            <Route path="/home" component={Home} />
            <Route path="/browse" component={Browse} />
            <Route path="/item/:id" component={ItemDetail} />
            <Route path="/login" component={Login} />
            <Route path="/register" component={Register} />
            {/* Secret admin login — not listed anywhere public */}
            <Route path={ADMIN_LOGIN_PATH} component={AdminLogin} />
            <Route path="/onboarding" component={Onboarding} />
            <Route path="/forgot-password" component={ForgotPassword} />
            <Route path="/reset-password" component={ResetPassword} />
            <Route path="/verify-email" component={VerifyEmail} />
            <Route path="/settings"><ProtectedRoute component={Settings} /></Route>
            <Route path="/sell"><ProtectedRoute component={Sell} /></Route>
            <Route path="/sell/:id"><ProtectedRoute component={Sell} /></Route>
            <Route path="/messages"><ProtectedRoute component={Messages} /></Route>
            <Route path="/chat/:id"><ProtectedRoute component={Chat} /></Route>
            <Route path="/profile"><ProtectedRoute component={Profile} /></Route>
            <Route path="/u/:username"><ProtectedRoute component={SellerPage} /></Route>
            <Route path="/payment/:id"><ProtectedRoute component={PaymentResult} /></Route>
            <Route path="/wishlist"><ProtectedRoute component={Wishlist} /></Route>
            <Route path="/events"><ProtectedRoute component={Events} /></Route>
            <Route path="/events/:id"><ProtectedRoute component={EventDetail} /></Route>
            <Route path="/invite/:code" component={Invite} />
            <Route path="/terms" component={TermsAndSafety} />
            <Route path="/admin"><AdminRoute component={AdminDashboard} /></Route>
            <Route><NotFound /></Route>
          </Switch>
          </Suspense>
          </ErrorBoundary>
        </div>

        {!hideBottomNav && <BottomNav unread={unread} />}
        <Toaster />
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}
