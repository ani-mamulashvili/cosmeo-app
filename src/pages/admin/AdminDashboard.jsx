import { useState, useEffect } from "react";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import { useTranslation } from "react-i18next";
import { A } from "@/pages/admin/adminText";
import { Link, useLocation } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import { ShieldCheck, Users, Package, Flag, LayoutGrid, Mail, CalendarDays, Ticket, ChevronLeft } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/useToast";
import { KpiCard, ComingSoon } from "@/pages/admin/adminUi";
import { ListingsTab } from "@/pages/admin/tabs/ListingsTab";
import { UsersTab } from "@/pages/admin/tabs/UsersTab";
import { QuickModerationTab } from "@/pages/admin/tabs/QuickModerationTab";
import { ReportsTab } from "@/pages/admin/tabs/ReportsTab";
import { WaitlistTab } from "@/pages/admin/tabs/WaitlistTab";
import { InvitesTab } from "@/pages/admin/tabs/InvitesTab";
import { EventsTab } from "@/pages/admin/tabs/EventsTab";

const TABS = [
  { id: "overview",  label: "მიმოხილვა",     icon: LayoutGrid },
  { id: "listings",  label: "განცხადებები",  icon: Package },
  { id: "users",     label: "მომხმარებლები", icon: Users },
  { id: "reports",   label: "რეპორტები",     icon: Flag },
  { id: "events",    label: "ივენთები",      icon: CalendarDays },
  { id: "waitlist",  label: "მოლოდინის სია", icon: Mail },
  { id: "invites",   label: "მოწვევები",     icon: Ticket },
];

// Tabs whose admin API routes run on the Cloudflare backend. Any tab not in
// this set shows "Coming soon" instead of failing requests.
const PORTED_TABS = new Set(["overview", "listings", "users", "reports", "events", "waitlist", "invites"]);

export default function AdminDashboard() {
  const { user, loading, isAdminSession, logout } = useAuth();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { t } = useTranslation(); // also re-renders the whole panel when the language changes (texts come from A())
  const [tab, setTab] = useState("overview");
  const [stats, setStats] = useState(null);
  const allowed = Boolean(user?.is_admin && isAdminSession);

  // Same rule as AdminRoute: without an admin session, back to the admin gate.
  useEffect(() => {
    if (!loading && !allowed) setLocation("/secret-admin-gate"); // ADMIN_LOGIN_PATH in App.jsx
  // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional: runs only when the listed values change
  }, [loading, allowed]);

  useEffect(() => {
    if (!allowed) return;
    api.admin.stats().then(setStats).catch(() => {});
  }, [allowed]);

  if (loading || !allowed) return null;

  return (
    <div className="min-h-full bg-background">

      {/* ── Header ── */}
      <div className="sticky top-0 md:top-16 z-30 bg-card/95 backdrop-blur-xl border-b border-border px-4 md:px-8 py-5">
        <div className="max-w-5xl mx-auto flex items-center gap-3">
          {/* Phones have no menu on this page: this arrow is the way out, to the
              profile, where the panel is opened (C3). Computers have the top menu.
              Not "history back": that could return to the admin sign-in gate. */}
          <Link
            href="/profile"
            aria-label={t("goBack")}
            data-testid="admin-back"
            className="md:hidden h-11 w-11 rounded-full bg-muted flex items-center justify-center hover:bg-muted/70 transition-colors shrink-0"
          >
            <ChevronLeft className="h-5 w-5 text-foreground" />
          </Link>
          <div className="h-11 w-11 rounded-2xl btn-lavender flex items-center justify-center shrink-0">
            <ShieldCheck size={20} className="text-white" />
          </div>
          <div className="flex-1">
            <h1 className="text-[19px] font-black text-foreground tracking-tight">{A("მართვის პანელი")}</h1>
            <p className="text-[12px] text-muted-foreground font-medium">{A("გამარჯობა, ადმინ!")}</p>
          </div>
          <span className="md:hidden"><LanguageSwitcher /></span>
          {/* Ends this admin session and every other session of the account. */}
          <button
            type="button"
            onClick={() => { logout(); setLocation("/secret-admin-gate"); }}
            data-testid="admin-logout"
            className="rounded-xl border border-border px-3 py-2 text-[12.5px] font-bold text-muted-foreground transition-colors hover:text-foreground"
          >
            {A("გამოსვლა")}
          </button>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 md:px-8 py-6 flex flex-col gap-6">

        {/* ── KPI cards ── */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <KpiCard
            icon={<Users size={20} className="text-white" />}
            label={A("ქართველი კრეატორები")}
            value={stats ? stats.totalUsers : "—"}
            gradient="bg-gradient-to-br from-lavender to-lavender"
          />
          <KpiCard
            icon={<Package size={20} className="text-white" />}
            label={A("აქტიური განცხადებები")}
            value={stats ? stats.activeListings : "—"}
            gradient="bg-gradient-to-br from-info to-info"
            delay={0.05}
          />
          <KpiCard
            icon={<Flag size={20} className="text-white" />}
            label={A("ღია რეპორტები")}
            value={stats ? stats.openReports : "—"}
            gradient="bg-gradient-to-br from-blush to-blush"
            delay={0.1}
          />
        </div>

        {/* ── Tabs ── */}
        <div className="flex gap-1.5 bg-muted/60 p-1.5 rounded-2xl w-fit flex-wrap">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              data-testid={`admin-tab-${id}`}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-[13px] font-bold transition-all duration-200 ${
                tab === id ? "bg-card text-primary shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon size={14} />
              {A(label)}
            </button>
          ))}
        </div>

        {/* ── Tab content ── */}
        <AnimatePresence mode="wait">
          <motion.div key={tab} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
            {!PORTED_TABS.has(tab) && <ComingSoon />}
            {PORTED_TABS.has(tab) && tab === "overview"  && <QuickModerationTab toast={toast} />}
            {PORTED_TABS.has(tab) && tab === "listings"  && <ListingsTab toast={toast} />}
            {PORTED_TABS.has(tab) && tab === "users"     && <UsersTab toast={toast} />}
            {PORTED_TABS.has(tab) && tab === "reports"   && <ReportsTab />}
            {PORTED_TABS.has(tab) && tab === "events"    && <EventsTab toast={toast} />}
            {PORTED_TABS.has(tab) && tab === "waitlist"  && <WaitlistTab />}
            {PORTED_TABS.has(tab) && tab === "invites"   && <InvitesTab toast={toast} />}
          </motion.div>
        </AnimatePresence>

      </div>
    </div>
  );
}
