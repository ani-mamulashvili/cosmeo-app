import { useState, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useTranslation } from "react-i18next";
import { useLocation, useSearch } from "wouter";
import { CONTACT_EMAIL } from "@/lib/contact";
import {
  ChevronLeft, ShieldCheck, Users, MapPin, AlertTriangle, ChevronDown, ScrollText, Star, Camera,
  MessageCircle, Truck, Wrench,
} from "lucide-react";
import LanguageSwitcher from "@/components/LanguageSwitcher";

// ── Controlled accordion section ──────────────────────────────────────────────
function Section({ icon: Icon, titleKey, children, accent = "primary", open, onToggle }) {
  const { t } = useTranslation();

  const accentMap = {
    primary:   "text-primary border-primary/30 bg-primary/5",
    secondary: "text-info-ink border-info/60 bg-info-soft/60",
    accent:    "text-accent-foreground border-lavender/50 bg-accent/40",
    warn:      "text-blush-ink border-blush bg-blush-soft/60",
  };

  return (
    <div className={`rounded-2xl border ${accentMap[accent]} overflow-hidden mb-3`}>
      <button
        onClick={onToggle}
        className="w-full flex items-center gap-3 px-4 py-4 text-left"
      >
        <Icon size={18} className="shrink-0 opacity-80" />
        <span className="flex-1 font-bold text-[15px] leading-snug">
          {t(titleKey)}
        </span>
        <motion.div animate={{ rotate: open ? 180 : 0 }} transition={{ duration: 0.2 }}>
          <ChevronDown size={16} className="opacity-60" />
        </motion.div>
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="overflow-hidden"
          >
            <div className="px-4 pb-5 pt-1 text-[13.5px] leading-relaxed text-foreground/80 space-y-2">
              {children}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Rule({ n, children }) {
  return (
    <div className="flex gap-3">
      <span className="shrink-0 w-5 h-5 mt-0.5 rounded-full bg-primary/15 text-primary text-[11px] font-extrabold flex items-center justify-center">
        {n}
      </span>
      <p>{children}</p>
    </div>
  );
}

function Tip({ icon: Icon, children }) {
  return (
    <div className="flex items-start gap-2 bg-card/70 rounded-xl px-3 py-2.5 border border-border/60">
      <Icon size={14} className="shrink-0 mt-0.5 text-primary/70" />
      <p className="text-[13px] leading-snug text-foreground/80">{children}</p>
    </div>
  );
}

function Hub({ city, place }) {
  return (
    <div className="flex items-center gap-2 rounded-xl bg-card/70 border border-border/60 px-3 py-2">
      <MapPin size={13} className="text-primary shrink-0" />
      <div>
        <p className="text-[12px] font-bold text-foreground/90">{city}</p>
        <p className="text-[11.5px] text-muted-foreground">{place}</p>
      </div>
    </div>
  );
}

// Recommended public meetup places (shown once: under the guides on wide
// screens, after the quick tips on phones).
const HUBS = [
  ["თბილისი / Tbilisi", "tos_hub_tbilisi"],
  ["ბათუმი / Batumi", "tos_hub_batumi"],
  ["ქუთაისი / Kutaisi", "tos_hub_kutaisi"],
  ["რუსთავი / Rustavi", "tos_hub_rustavi"],
  ["ზუგდიდი / Zugdidi", "tos_hub_zugdidi"],
  ["პოტი / Poti", "tos_hub_poti"],
  ["გორი / Gori", "tos_hub_gori"],
];

function MeetupHubs({ className = "" }) {
  const { t } = useTranslation();
  return (
    <div className={className}>
      <p className="font-extrabold text-[13px] text-muted-foreground uppercase tracking-wider mb-2 px-1">
        {t("tos_safety_hubs_title")}
      </p>
      <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
        {HUBS.map(([city, key]) => <Hub key={key} city={city} place={t(key)} />)}
      </div>
    </div>
  );
}

export default function TermsAndSafety() {
  const { t } = useTranslation();
  const [, setLocation] = useLocation();
  const search = useSearch();

  const initialTab = new URLSearchParams(search).get("tab") === "terms" ? "terms" : "safety";

  const [tab, setTab] = useState(initialTab);

  const [openSections, setOpenSections] = useState({});

  const toggleSection = useCallback((key) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  return (
    <div className="min-h-screen bg-background">
      {/* ── Sticky header ─────────────────────────────────────────────────── */}
      {/* md:top-16 pushes the sticky header below the fixed DesktopNav on desktop */}
      <div className="sticky top-0 md:top-16 z-40 bg-background/95 backdrop-blur-sm border-b border-border/40">
       <div className="mx-auto max-w-6xl px-4 md:px-8 py-3 flex items-center gap-3">
        <button
          onClick={() => window.history.length > 1 ? window.history.back() : setLocation("/")}
          className="h-11 w-11 rounded-full bg-muted flex items-center justify-center hover:bg-muted/70 transition-colors shrink-0"
        >
          <ChevronLeft className="h-5 w-5 text-foreground" />
        </button>
        <div className="flex-1">
          <h1 className="type-heading text-foreground">
            {t("tos_pageTitle")}
          </h1>
          <p className="text-[11px] text-muted-foreground">
            {t("tos_pageSubtitle")}
          </p>
        </div>
        {/* Always-visible language switcher — hidden on md+ because DesktopNav has one */}
        <div className="md:hidden">
          <LanguageSwitcher />
        </div>
       </div>
      </div>

      {/* Wide screens: one centred column instead of edge-to-edge boxes. */}
      <div className="mx-auto max-w-6xl md:px-4">

      {/* ── Tab switcher ──────────────────────────────────────────────────── */}
      <div className="px-4 pt-4 pb-2 md:pt-6 md:pb-4">
        <div className="flex bg-muted rounded-2xl p-1 gap-1 md:max-w-xl">
          {[
            { key: "safety", icon: ShieldCheck, labelKey: "tos_tab_safety" },
            { key: "terms",  icon: ScrollText,  labelKey: "tos_tab_terms"  },
          ].map(({ key, icon: Icon, labelKey }) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`flex-1 flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-[13px] font-bold transition-all ${
                tab === key
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon size={14} />
              {t(labelKey)}
            </button>
          ))}
        </div>
      </div>

      <div className="px-4 pb-24 pt-2">
        <AnimatePresence mode="wait">
          {tab === "safety" && (
            <motion.div
              key="safety"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-8 lg:items-start"
            >
              {/* Left (main) column on wide screens: intro + the guides */}
              <div className="min-w-0">
              {/* Hero card */}
              <div className="rounded-2xl bg-gradient-to-br from-primary/20 to-secondary/20 border border-primary/20 px-4 py-4 mb-4">
                <div className="flex items-center gap-2 mb-1.5">
                  <ShieldCheck size={18} className="text-primary" />
                  <span className="font-extrabold text-[15px] text-primary">
                    {t("tos_safety_hero_title")}
                  </span>
                </div>
                <p className="text-[13px] text-foreground/75 leading-relaxed">
                  {t("tos_safety_hero_desc")}
                </p>
              </div>

              <Section icon={Users}         titleKey="tos_safety_s1_title" accent="primary"
                open={!!openSections["tos_safety_s1_title"]} onToggle={() => toggleSection("tos_safety_s1_title")}>
                <div className="space-y-2">
                  <Rule n={1}>{t("tos_safety_s1_r1")}</Rule>
                  <Rule n={2}>{t("tos_safety_s1_r2")}</Rule>
                  <Rule n={3}>{t("tos_safety_s1_r3")}</Rule>
                  <Rule n={4}>{t("tos_safety_s1_r4")}</Rule>
                  <Rule n={5}>{t("tos_safety_s1_r5")}</Rule>
                </div>
              </Section>

              <Section icon={MapPin}        titleKey="tos_safety_s2_title" accent="secondary"
                open={!!openSections["tos_safety_s2_title"]} onToggle={() => toggleSection("tos_safety_s2_title")}>
                <div className="space-y-2">
                  <Rule n={1}>{t("tos_safety_s2_r1")}</Rule>
                  <Rule n={2}>{t("tos_safety_s2_r2")}</Rule>
                  <Rule n={3}>{t("tos_safety_s2_r3")}</Rule>
                  <Rule n={4}>{t("tos_safety_s2_r4")}</Rule>
                  <Rule n={5}>{t("tos_safety_s2_r5")}</Rule>
                </div>
              </Section>

              <Section icon={AlertTriangle} titleKey="tos_safety_s3_title" accent="warn"
                open={!!openSections["tos_safety_s3_title"]} onToggle={() => toggleSection("tos_safety_s3_title")}>
                <div className="space-y-2">
                  <Rule n={1}>{t("tos_safety_s3_r1")}</Rule>
                  <Rule n={2}>{t("tos_safety_s3_r2")}</Rule>
                  <Rule n={3}>{t("tos_safety_s3_r3")}</Rule>
                  <Rule n={4}>{t("tos_safety_s3_r4")}</Rule>
                  <Rule n={5}>{t("tos_safety_s3_r5")}</Rule>
                </div>
              </Section>

              <Section icon={Users}         titleKey="tos_safety_s4_title" accent="secondary"
                open={!!openSections["tos_safety_s4_title"]} onToggle={() => toggleSection("tos_safety_s4_title")}>
                <div className="space-y-2">
                  <Rule n={1}>{t("tos_safety_s4_r1")}</Rule>
                  <Rule n={2}>{t("tos_safety_s4_r2")}</Rule>
                  <Rule n={3}>{t("tos_safety_s4_r3")}</Rule>
                  <Rule n={4}>{t("tos_safety_s4_r4")}</Rule>
                  <Rule n={5}>{t("tos_safety_s4_r5")}</Rule>
                </div>
              </Section>

              <Section icon={Truck}         titleKey="tos_safety_s5_title" accent="primary"
                open={!!openSections["tos_safety_s5_title"]} onToggle={() => toggleSection("tos_safety_s5_title")}>
                <div className="space-y-2">
                  <Rule n={1}>{t("tos_safety_s5_r1")}</Rule>
                  <Rule n={2}>{t("tos_safety_s5_r2")}</Rule>
                  <Rule n={3}>{t("tos_safety_s5_r3")}</Rule>
                  <Rule n={4}>{t("tos_safety_s5_r4")}</Rule>
                  <Rule n={5}>{t("tos_safety_s5_r5")}</Rule>
                </div>
              </Section>

              {/* Found a problem after getting the item: 6 steps */}
              <Section icon={Wrench}        titleKey="defect_resolution_title" accent="warn"
                open={!!openSections["defect_resolution_title"]} onToggle={() => toggleSection("defect_resolution_title")}>
                <p className="mb-3 font-semibold">{t("defect_resolution_subtitle")}</p>
                <div className="space-y-2.5" data-testid="defect-guide">
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <Rule key={n} n={n}>
                      <span className="font-bold text-foreground">{t(`defect_step${n}_title`)}.</span>{" "}
                      {t(`defect_step${n}_desc`)}
                    </Rule>
                  ))}
                </div>
              </Section>

              {/* Wide screens: meetup places under the guides, three across */}
              <MeetupHubs className="hidden lg:block mt-5" />
              </div>

              {/* Side panel on wide screens; on phones it simply follows the guides. */}
              <aside className="mt-4 lg:mt-0 space-y-4">
              <div>
                <p className="font-extrabold text-[13px] text-muted-foreground uppercase tracking-wider mb-2 px-1">
                  {t("tos_safety_tips_title")}
                </p>
                <div className="space-y-2">
                  <Tip icon={Camera}>{t("tos_safety_tip1")}</Tip>
                  <Tip icon={MessageCircle}>{t("tos_safety_tip2")}</Tip>
                  <Tip icon={Users}>{t("tos_safety_tip3")}</Tip>
                  <Tip icon={Star}>{t("tos_safety_tip4")}</Tip>
                </div>
              </div>

              {/* Phones and tablets: meetup places here, after the tips */}
              <MeetupHubs className="lg:hidden" />

              <div className="rounded-2xl border border-gold bg-gold-soft px-4 py-3">
                <div className="flex items-center gap-2 mb-1">
                  <Star size={15} className="text-gold-ink" />
                  <p className="font-extrabold text-[13.5px] text-gold-ink">
                    {t("tos_safety_trust_title")}
                  </p>
                </div>
                <p className="text-[13px] text-gold-ink leading-relaxed">
                  {t("tos_safety_trust_desc")}
                </p>
              </div>
              </aside>
            </motion.div>
          )}

          {tab === "terms" && (
            <motion.div
              key="terms"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.2 }}
              className="md:max-w-3xl"
            >
              <div className="rounded-2xl bg-muted border border-border/40 px-4 py-3 mb-4 text-[12px] text-muted-foreground">
                <span className="font-bold text-foreground/70">{t("tos_effectiveLabel")}: </span>
                {t("tos_effectiveDate")}
                <span className="mx-2 opacity-40">·</span>
                <span className="font-bold text-foreground/70">{t("tos_jurisdictionLabel")}: </span>
                {t("tos_jurisdiction")}
              </div>

              <Section icon={ScrollText}    titleKey="tos_t1_title" accent="primary"
                open={!!openSections["tos_t1_title"]} onToggle={() => toggleSection("tos_t1_title")}>
                <p>{t("tos_t1_p1")}</p>
                <p>{t("tos_t1_p2")}</p>
              </Section>

              <Section icon={Users}         titleKey="tos_t2_title" accent="primary"
                open={!!openSections["tos_t2_title"]} onToggle={() => toggleSection("tos_t2_title")}>
                <div className="space-y-2">
                  <Rule n={1}>{t("tos_t2_r1")}</Rule>
                  <Rule n={2}>{t("tos_t2_r2")}</Rule>
                  <Rule n={3}>{t("tos_t2_r3")}</Rule>
                  <Rule n={4}>{t("tos_t2_r4")}</Rule>
                  <Rule n={5}>{t("tos_t2_r5")}</Rule>
                </div>
              </Section>

              <Section icon={MapPin}        titleKey="tos_t3_title" accent="secondary"
                open={!!openSections["tos_t3_title"]} onToggle={() => toggleSection("tos_t3_title")}>
                <p>{t("tos_t3_p1")}</p>
                <div className="space-y-2 mt-2">
                  <Rule n={1}>{t("tos_t3_r1")}</Rule>
                  <Rule n={2}>{t("tos_t3_r2")}</Rule>
                  <Rule n={3}>{t("tos_t3_r3")}</Rule>
                  <Rule n={4}>{t("tos_t3_r4")}</Rule>
                </div>
              </Section>

              <Section icon={ShieldCheck}   titleKey="tos_t4_title" accent="accent"
                open={!!openSections["tos_t4_title"]} onToggle={() => toggleSection("tos_t4_title")}>
                <p>{t("tos_t4_p1")}</p>
                <div className="space-y-2 mt-2">
                  <Rule n={1}>{t("tos_t4_r1")}</Rule>
                  <Rule n={2}>{t("tos_t4_r2")}</Rule>
                  <Rule n={3}>{t("tos_t4_r3")}</Rule>
                  <Rule n={4}>{t("tos_t4_r4")}</Rule>
                  <Rule n={5}>{t("tos_t4_r5")}</Rule>
                </div>
              </Section>

              <Section icon={AlertTriangle} titleKey="tos_t5_title" accent="warn"
                open={!!openSections["tos_t5_title"]} onToggle={() => toggleSection("tos_t5_title")}>
                <p>{t("tos_t5_p1")}</p>
                <div className="space-y-2 mt-2">
                  <Rule n={1}>{t("tos_t5_r1")}</Rule>
                  <Rule n={2}>{t("tos_t5_r2")}</Rule>
                  <Rule n={3}>{t("tos_t5_r3")}</Rule>
                </div>
              </Section>

              <Section icon={Star}          titleKey="tos_t6_title" accent="secondary"
                open={!!openSections["tos_t6_title"]} onToggle={() => toggleSection("tos_t6_title")}>
                <p>{t("tos_t6_p1")}</p>
                <div className="space-y-2 mt-2">
                  <Rule n={1}>{t("tos_t6_r1")}</Rule>
                  <Rule n={2}>{t("tos_t6_r2")}</Rule>
                  <Rule n={3}>{t("tos_t6_r3")}</Rule>
                </div>
              </Section>

              <Section icon={ScrollText}    titleKey="tos_t7_title" accent="primary"
                open={!!openSections["tos_t7_title"]} onToggle={() => toggleSection("tos_t7_title")}>
                <p>{t("tos_t7_p1")}</p>
                <p className="mt-1">{t("tos_t7_p2")}</p>
              </Section>

              <Section icon={ScrollText}    titleKey="tos_t8_title" accent="primary"
                open={!!openSections["tos_t8_title"]} onToggle={() => toggleSection("tos_t8_title")}>
                <p>{t("tos_t8_p1")}</p>
                <div className="space-y-2 mt-2">
                  <Rule n={1}>{t("tos_t8_r1")}</Rule>
                  <Rule n={2}>{t("tos_t8_r2")}</Rule>
                  <Rule n={3}>{t("tos_t8_r3")}</Rule>
                  <Rule n={4}>{t("tos_t8_r4")}</Rule>
                  <Rule n={5}>{t("tos_t8_r5")}</Rule>
                </div>
              </Section>

              <Section icon={AlertTriangle} titleKey="tos_t9_title" accent="warn"
                open={!!openSections["tos_t9_title"]} onToggle={() => toggleSection("tos_t9_title")}>
                <p>{t("tos_t9_p1")}</p>
              </Section>

              <Section icon={ScrollText}    titleKey="tos_t10_title" accent="primary"
                open={!!openSections["tos_t10_title"]} onToggle={() => toggleSection("tos_t10_title")}>
                <p>{t("tos_t10_p1")}</p>
                <p className="mt-1">{t("tos_t10_p2")}</p>
              </Section>

              <Section icon={ScrollText}    titleKey="tos_t11_title" accent="primary"
                open={!!openSections["tos_t11_title"]} onToggle={() => toggleSection("tos_t11_title")}>
                <p>{t("tos_t11_p1")}</p>
                <div className="space-y-2 mt-2">
                  {[1, 2, 3, 4, 5, 6].map((n) => <Rule key={n} n={n}>{t(`tos_t11_r${n}`, { email: CONTACT_EMAIL })}</Rule>)}
                </div>
              </Section>

              <div className="mt-4 rounded-2xl border border-border/50 bg-muted/50 px-4 py-3 text-[12.5px] text-muted-foreground text-center">
                {t("tos_contactLine")}{" "}
                <a
                  href={`mailto:${CONTACT_EMAIL}`}
                  className="text-primary font-bold underline underline-offset-2"
                >
                  {CONTACT_EMAIL}
                </a>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      </div>
    </div>
  );
}
