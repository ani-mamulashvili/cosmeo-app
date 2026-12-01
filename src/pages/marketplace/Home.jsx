import { useState, useMemo, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { getThumbUrl } from "@/lib/imageUtils";
import {
  Search, X, ShieldCheck, Sparkles, LayoutGrid, Shirt, Waves, Footprints, Shield, Scissors, Gem,
  Archive, ShoppingCart, CalendarDays, Paintbrush, ChevronRight,
} from "lucide-react";
import { Link, useLocation } from "wouter";
import ListingCard from "@/components/ListingCard";
import { api } from "@/lib/api";
import { useAuth } from "@/hooks/useAuth";
import { useTranslation } from "react-i18next";
import HeaderControls from "@/components/HeaderControls";
import ListingCardSkeleton from "@/components/ListingCardSkeleton";
import BrandMark from "@/components/BrandMark";
import Logo from "@/components/Logo";
import Price from "@/components/Price";
import EventCard from "@/components/EventCard";

const CAT_MAP = {
  costume: "outfit", armor: "prop", wig: "wig",
  prop: "prop", accessories: "accessories",
};

// Home tabs use only palette colours: lavender = buy (main), light blue =
// rent (rentals are always light blue), light pink = commission.
const MARKETPLACE_TYPES = [
  {
    id: "buy",
    icon: ShoppingCart,
    tKey: "typeBuy",
    activeClass: "bg-card text-lavender-ink shadow-sm ring-1 ring-lavender",
    desktopActiveClass: "bg-lavender-soft text-lavender-ink",
    iconBg: "bg-lavender-soft text-lavender-ink",
  },
  {
    id: "rent",
    icon: CalendarDays,
    tKey: "typeRent",
    activeClass: "bg-card text-info-ink shadow-sm ring-1 ring-info",
    desktopActiveClass: "bg-info-soft text-info-ink",
    iconBg: "bg-info-soft text-info-ink",
  },
  {
    id: "commission",
    icon: Paintbrush,
    tKey: "typeCommission",
    activeClass: "bg-card text-blush-ink shadow-sm ring-1 ring-blush",
    desktopActiveClass: "bg-blush-soft text-blush-ink",
    iconBg: "bg-blush-soft text-blush-ink",
  },
];
// "Commission" (order a custom costume) stays hidden until crafters take orders;
// switch this to true to show the tab again.
const SHOW_COMMISSION = false;
const VISIBLE_TYPES = MARKETPLACE_TYPES.filter((type) => SHOW_COMMISSION || type.id !== "commission");

// Categories: one lavender style for all (no random pastel per category).
const CATEGORIES = [
  { id: "all",          icon: LayoutGrid, tKey: "all" },
  { id: "outfit",       icon: Shirt,      tKey: "outfits" },
  { id: "wig",          icon: Waves,      tKey: "wigs" },
  { id: "shoes",        icon: Footprints, tKey: "shoes" },
  { id: "prop",         icon: Shield,     tKey: "props" },
  { id: "accessories",  icon: Gem,        tKey: "accessories" },
  { id: "crafting",     icon: Scissors,   tKey: "materials" },
  { id: "collectibles", icon: Archive,    tKey: "collectibles" },
];
const CATEGORY_ACTIVE = "bg-lavender-soft text-lavender-ink ring-1 ring-lavender";

function SkeletonGrid({ count = 8 }) {
  return (
    <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
      {Array.from({ length: count }).map((_, i) => (
        <ListingCardSkeleton key={i} />
      ))}
    </div>
  );
}

function SectionHeader({ title, count, onViewAll, t }) {
  return (
    <div className="flex items-center justify-between mb-5 px-1">
      <h2 className="type-heading text-foreground">{title}</h2>
      {count > 4 && onViewAll && (
        <button
          onClick={onViewAll}
          className="flex items-center gap-1 text-sm font-bold text-primary hover:text-primary/70 transition-colors"
        >
          {t("viewAll")} <ChevronRight className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

// ── Cosmic hero background ────────────────────────────────────────────
const HERO_STARS = [
  { top: "8%",  left: "5%",   s: 1.5, d: 0.0,  gold: false },
  { top: "18%", left: "12%",  s: 1.0, d: 1.2,  gold: true  },
  { top: "6%",  left: "22%",  s: 2.0, d: 0.4,  gold: false },
  { top: "30%", left: "3%",   s: 1.0, d: 2.1,  gold: false },
  { top: "45%", left: "7%",   s: 1.5, d: 0.7,  gold: true  },
  { top: "60%", left: "4%",   s: 1.0, d: 1.6,  gold: false },
  { top: "75%", left: "14%",  s: 2.0, d: 0.2,  gold: false },
  { top: "85%", left: "6%",   s: 1.5, d: 1.9,  gold: true  },
  { top: "92%", left: "18%",  s: 1.0, d: 0.5,  gold: false },
  { top: "10%", left: "88%",  s: 1.5, d: 0.6,  gold: false },
  { top: "22%", left: "93%",  s: 1.0, d: 1.1,  gold: true  },
  { top: "35%", left: "88%",  s: 2.0, d: 0.9,  gold: false },
  { top: "50%", left: "95%",  s: 1.0, d: 2.3,  gold: false },
  { top: "65%", left: "90%",  s: 1.5, d: 0.6,  gold: true  },
  { top: "80%", left: "86%",  s: 1.0, d: 1.4,  gold: false },
  { top: "90%", left: "92%",  s: 2.0, d: 0.3,  gold: false },
  { top: "15%", left: "45%",  s: 1.0, d: 1.8,  gold: true  },
  { top: "5%",  left: "60%",  s: 1.5, d: 0.1,  gold: false },
  { top: "92%", left: "40%",  s: 1.0, d: 1.5,  gold: false },
  { top: "88%", left: "55%",  s: 1.5, d: 2.0,  gold: true  },
  { top: "70%", left: "75%",  s: 1.0, d: 0.8,  gold: false },
  { top: "40%", left: "78%",  s: 1.5, d: 1.3,  gold: true  },
  { top: "55%", left: "25%",  s: 1.0, d: 0.4,  gold: false },
  { top: "20%", left: "72%",  s: 1.5, d: 2.4,  gold: false },
  { top: "50%", left: "48%",  s: 1.0, d: 1.0,  gold: true  },
];

function CosmicStars() {
  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
      {/* Glow blobs */}
      <div className="absolute top-[-30%] left-[-8%] w-[500px] h-[500px] rounded-full opacity-0 dark:opacity-25 bg-[radial-gradient(circle,_hsl(var(--lavender))_0%,_transparent_70%)] blur-3xl transition-opacity duration-500" />
      <div className="absolute bottom-[-30%] right-[-8%] w-[420px] h-[420px] rounded-full opacity-0 dark:opacity-20 bg-[radial-gradient(circle,_hsl(var(--info))_0%,_transparent_70%)] blur-3xl transition-opacity duration-500" />
      {/* Light mode whisper glow */}
      <div className="absolute top-[5%] right-[15%] w-[280px] h-[280px] rounded-full opacity-40 dark:opacity-0 bg-[radial-gradient(circle,_hsl(var(--lavender))_0%,_transparent_70%)] blur-2xl transition-opacity duration-500" />
      <div className="absolute bottom-[5%] left-[20%] w-[200px] h-[200px] rounded-full opacity-30 dark:opacity-0 bg-[radial-gradient(circle,_hsl(var(--blush))_0%,_transparent_70%)] blur-2xl transition-opacity duration-500" />
      {/* Stars */}
      {HERO_STARS.map((star, i) => (
        <div
          key={i}
          className={`hero-star ${star.gold ? "hero-star-gold" : "hero-star-silver"}`}
          style={{
            top: star.top,
            left: star.left,
            width:  star.s * 2 + "px",
            height: star.s * 2 + "px",
            animationDelay: star.d + "s",
          }}
        />
      ))}
    </div>
  );
}

function CommissionComingSoon({ t }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex flex-col items-center justify-center py-20 text-center px-6"
    >
      <div className="h-20 w-20 rounded-full bg-blush-soft flex items-center justify-center mb-5">
        <Paintbrush className="h-9 w-9 text-blush-ink" />
      </div>
      <h3 className="type-title text-foreground mb-2">{t("commissionComingSoonTitle", "Commission Coming Soon")}</h3>
      <p className="text-sm text-muted-foreground font-medium leading-relaxed max-w-xs mb-6">
        {t("commissionComingSoonDesc", "Commission listings will let you hire skilled creators for custom cosplay, props, and handmade pieces. Stay tuned!")}
      </p>
      <Link href="/sell">
        <button className="h-11 px-7 rounded-2xl btn-lavender text-sm font-bold">
          {t("sellBtn")}
        </button>
      </Link>
    </motion.div>
  );
}

export default function Home() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [, setLocation] = useLocation();
  const [marketplaceType, setMarketplaceType] = useState("buy");
  const [activeCategory, setActiveCategory] = useState("all");
  const [query, setQuery] = useState("");
  const [apiItems, setApiItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [events, setEvents] = useState([]);
  const listingsRef = useRef(null);
  const [safetyCardClosed, setSafetyCardClosed] = useState(
    () => localStorage.getItem("kosmeo_safety_card_v1") === "1"
  );

  function dismissSafetyCard() {
    localStorage.setItem("kosmeo_safety_card_v1", "1");
    setSafetyCardClosed(true);
  }

  const fetchListings = () => {
    setLoading(true);
    api.listings.list({ limit: 80 })
      .then(data => {
        const normalised = (data || []).map(l => ({
          ...l,
          category: CAT_MAP[l.category] || l.category,
          location: l.seller_location || l.location || "",
        }));
        setApiItems(normalised);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    api.events.list().then((e) => setEvents(e || [])).catch(() => {});
  }, []);

  useEffect(() => {
    fetchListings();
    window.addEventListener("kosmeo:listingChanged", fetchListings);
    return () => window.removeEventListener("kosmeo:listingChanged", fetchListings);
  }, []);

  const typeFiltered = useMemo(() => {
    if (marketplaceType === "commission") return [];
    return apiItems.filter(i =>
      marketplaceType === "buy" ? i.is_for_sale : i.is_for_rent
    );
  }, [marketplaceType, apiItems]);

  const filtered = useMemo(() => {
    if (marketplaceType === "commission") return [];
    return typeFiltered.filter(item => {
      const catMatch = activeCategory === "all" || item.category === activeCategory;
      const q = query.trim().toLowerCase();
      const textMatch = !q || [item.title, item.fandom, item.location, item.seller_username]
        .some(f => (f || "").toLowerCase().includes(q));
      return catMatch && textMatch;
    });
  }, [typeFiltered, activeCategory, query, marketplaceType]);

  const showEditorial = marketplaceType === "buy" && activeCategory === "all" && !query.trim();

  const spotlightListings = useMemo(() =>
    apiItems.filter(i => i.is_featured && i.images?.length > 0),
    [apiItems]
  );
  const newArrivals = useMemo(() => typeFiltered.slice(0, 8), [typeFiltered]);

  const scrollToListings = () =>
    listingsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });

  const handleCategoryClick = (catId) => {
    setActiveCategory(catId);
    scrollToListings();
  };

  const handleTypeChange = (typeId) => {
    setMarketplaceType(typeId);
    setActiveCategory("all");
    setQuery("");
  };

  // The full catalog (server search over every listing) with this search
  // and category. Home itself only holds the newest listings.
  const openCatalog = () => {
    const params = new URLSearchParams();
    if (query.trim()) params.set("search", query.trim().slice(0, 100));
    if (activeCategory !== "all") params.set("category", activeCategory);
    const qs = params.toString();
    setLocation(`/browse${qs ? `?${qs}` : ""}`);
  };
  const searchOnEnter = (e) => {
    if (e.key === "Enter" && query.trim()) { e.preventDefault(); openCatalog(); }
  };

  const activeType = MARKETPLACE_TYPES.find(t => t.id === marketplaceType);
  const activeCat  = CATEGORIES.find(c => c.id === activeCategory);

  return (
    <div className="flex flex-col min-h-full bg-background">

      {/* ── Sticky header ────────────────────────────────────────────── */}
      <div className="sticky top-0 z-40 bg-card/97 backdrop-blur-xl border-b border-border/20">

        {/* Brand row — mobile only */}
        <div className="md:hidden flex items-center justify-between gap-2 px-5 max-[399px]:px-4 pt-11 pb-3">
          {/* The controls on the right (language, theme, bell, avatar) take
              about 200px and this column is at most 428px wide, so the logo
              shrinks to fit beside them: medium from 390px, small from 360px,
              only the moon below that. Measured: no overlap from 320px up. */}
          <h1 className="min-w-0">
            <span className="sr-only">Cosmeo</span>
            <span className="hidden min-[390px]:inline-flex"><Logo size="md" /></span>
            <span className="hidden min-[360px]:max-[389px]:inline-flex"><Logo size="sm" /></span>
            <span className="inline-flex min-[360px]:hidden"><Logo size="md" showWord={false} /></span>
          </h1>
          <HeaderControls />
        </div>

        {/* Search bar — mobile only (desktop search lives in the centered hero below) */}
        <div className="md:hidden px-5 pb-3">
          <div className="relative">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-primary pointer-events-none" />
            <input
              type="text"
              placeholder={t("searchBrowsePlaceholder")}
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={searchOnEnter}
              enterKeyHint="search"
              className="w-full h-13 pl-12 pr-10 py-3.5 rounded-2xl bg-muted text-base font-medium placeholder:text-muted-foreground border-none outline-none focus:ring-2 focus:ring-primary/25 transition-shadow"
              data-testid="input-home-search"
            />
            <AnimatePresence>
              {query && (
                <motion.button
                  initial={{ opacity: 0, scale: 0.7 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.7 }}
                  onClick={() => setQuery("")}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 h-6 w-6 rounded-full bg-muted-foreground/20 flex items-center justify-center"
                >
                  <X className="h-3.5 w-3.5 text-muted-foreground" />
                </motion.button>
              )}
            </AnimatePresence>
          </div>
        </div>

      </div>

      {/* ── Centered hero + search (desktop) ─────────────────────────── */}
      <div className="hidden md:block relative overflow-hidden border-b border-border/20 bg-signature-soft">
        <CosmicStars />
        <div className="relative isolate z-10 px-8 py-14">
          {/* Brand watermark — large, translucent, sits behind the headline */}
          <div
            className="pointer-events-none absolute inset-0 z-[-1] flex items-center justify-center overflow-hidden opacity-[0.15]"
            aria-hidden="true"
          >
            <BrandMark variant="fine" title={null} className="h-auto w-[560px] max-w-none shrink-0" />
          </div>

          <div className="flex flex-col items-center justify-center text-center max-w-4xl mx-auto mb-8 w-full">
            <div className="mb-4"><Logo size="md" /></div>
            {/* Same height in both languages, so switching language never
                resizes the banner or moves the moon behind it: the Georgian
                title needs 2 lines below 1024px and the Georgian tagline
                always needs 2, so that room is kept for English too and the
                shorter English text sits centred in it. */}
            <h1 className="type-display text-foreground mb-4 md:max-lg:min-h-[2lh] md:max-lg:grid md:max-lg:place-items-center">
              {t("heroHeadline")}
            </h1>
            <p className="text-lg text-muted-foreground font-medium leading-relaxed max-w-lg mb-7 min-h-[2lh] grid place-items-center">
              {t("heroTagline")}
            </p>
            <div className="flex items-center gap-3 mb-8">
              <Link href="/sell">
                <button className="h-11 px-7 rounded-2xl btn-signature text-sm font-bold">
                  {t("sellBtn")}
                </button>
              </Link>
              <button
                onClick={scrollToListings}
                className="h-11 px-7 rounded-2xl bg-card border border-border text-sm font-bold text-foreground hover:bg-muted/50 transition-all"
              >
                {t("heroExplore", "Explore listings")}
              </button>
            </div>

            {/* Search bar */}
            <div className="relative w-full">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-primary pointer-events-none" />
              <input
                type="text"
                placeholder={t("searchBrowsePlaceholder")}
                value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={searchOnEnter}
                enterKeyHint="search"
                className="w-full h-14 pl-12 pr-10 py-3.5 rounded-2xl text-base font-medium outline-none transition-shadow bg-card border border-border shadow-sm text-foreground placeholder:text-muted-foreground focus:ring-2 focus:ring-ring"
                data-testid="input-home-search-desktop"
              />
              <AnimatePresence>
                {query && (
                  <motion.button
                    initial={{ opacity: 0, scale: 0.7 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.7 }}
                    onClick={() => setQuery("")}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 h-6 w-6 rounded-full bg-muted-foreground/20 flex items-center justify-center"
                  >
                    <X className="h-3.5 w-3.5 text-muted-foreground" />
                  </motion.button>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>

      {/* ── Main content: sidebar + feed grid ───────────────────────── */}
      <div
        className="flex-1 px-4 pt-5 pb-20 md:px-8 md:pt-8 md:max-w-[1600px] md:w-full grid grid-cols-1 md:grid-cols-4 gap-6 items-start"
        ref={listingsRef}
      >

        {/* ── Sidebar (desktop: fixed column / mobile: compact bars) ──── */}
        <div className="md:col-span-1 md:sticky md:top-28 flex flex-col gap-3 md:gap-4 -mx-4 px-4 md:mx-0 md:px-0">

          {/* Nav actions — mobile: sleek segmented control / desktop: stacked list */}
          <div className="flex md:hidden items-center gap-1 bg-muted/70 rounded-2xl p-1">
            {VISIBLE_TYPES.map(type => {
              const active = marketplaceType === type.id;
              return (
                <motion.button
                  key={type.id}
                  whileTap={{ scale: 0.985 }}
                  onClick={() => handleTypeChange(type.id)}
                  data-testid={`mobile-type-${type.id}`}
                  aria-pressed={active}
                  className={`flex-1 flex items-center justify-center gap-1.5 px-2 py-2 rounded-xl text-xs font-bold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                    active ? type.activeClass : "text-muted-foreground"
                  }`}
                >
                  <type.icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{t(type.tKey)}</span>
                </motion.button>
              );
            })}
          </div>
          <div className="hidden md:flex md:flex-col gap-2 md:bg-card md:card-shadow md:rounded-2xl md:p-3">
            <span className="text-[10px] font-black text-muted-foreground uppercase tracking-widest px-2 pb-1">
              {t("browseLabel", "Browse")}
            </span>
            {VISIBLE_TYPES.map(type => {
              const active = marketplaceType === type.id;
              return (
                <motion.button
                  key={type.id}
                  whileTap={{ scale: 0.985 }}
                  onClick={() => handleTypeChange(type.id)}
                  data-testid={`desktop-type-${type.id}`}
                  aria-pressed={active}
                  className={`flex items-center gap-2 px-3 py-2.5 rounded-2xl text-sm font-bold w-full transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                    active ? type.desktopActiveClass : "text-muted-foreground hover:bg-muted/80"
                  }`}
                >
                  <type.icon className="h-4 w-4 shrink-0" />
                  {t(type.tKey)}
                </motion.button>
              );
            })}
          </div>

          {/* Categories — mobile: horizontal-scroll pill bar / desktop: stacked list */}
          <div className="flex overflow-x-auto whitespace-nowrap gap-2 py-2 no-scrollbar md:hidden">
            {CATEGORIES.map(cat => {
              const active = activeCategory === cat.id;
              return (
                <motion.button
                  key={cat.id}
                  whileTap={{ scale: 0.985 }}
                  onClick={() => handleCategoryClick(cat.id)}
                  data-testid={`mobile-cat-${cat.id}`}
                  aria-pressed={active}
                  className={`px-3 py-1 text-xs font-bold rounded-full border shrink-0 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                    active
                      ? "bg-primary text-primary-foreground border-primary"
                      : "border-border bg-card text-foreground active:bg-lavender-soft"
                  }`}
                >
                  {t(cat.tKey)}
                </motion.button>
              );
            })}
          </div>
          <div className="hidden md:flex md:flex-col gap-2 md:bg-card md:card-shadow md:rounded-2xl md:p-3">
            <span className="text-[10px] font-black text-muted-foreground uppercase tracking-widest px-2 pb-1">
              {t("categories")}
            </span>
            {CATEGORIES.map(cat => {
              const active = activeCategory === cat.id;
              return (
                <motion.button
                  key={cat.id}
                  whileTap={{ scale: 0.985 }}
                  onClick={() => handleCategoryClick(cat.id)}
                  data-testid={`desktop-cat-${cat.id}`}
                  aria-pressed={active}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-bold w-full transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                    active
                      ? CATEGORY_ACTIVE
                      : "text-muted-foreground hover:text-primary hover:bg-muted"
                  }`}
                >
                  <cat.icon className="h-3.5 w-3.5 shrink-0" />
                  {t(cat.tKey)}
                </motion.button>
              );
            })}
          </div>
        </div>

        {/* ── Product feed ─────────────────────────────────────────── */}
        <div className="md:col-span-3 min-w-0">

        {/* Safety card */}
        <AnimatePresence>
          {!safetyCardClosed && !user && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8, height: 0, marginBottom: 0 }}
              transition={{ duration: 0.22 }}
              className="flex items-start gap-3 bg-gradient-to-r from-primary/10 to-secondary/10 border border-primary/20 rounded-2xl px-4 py-3.5 mb-6"
            >
              <ShieldCheck className="h-5 w-5 text-primary shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="font-extrabold text-sm text-foreground leading-tight">{t("newToCosmeo")}</p>
                <p className="text-xs text-muted-foreground font-medium mt-0.5">{t("newToCosmeoDesc")}</p>
                <button onClick={() => setLocation("/terms")} className="mt-2 text-xs font-bold text-primary hover:underline">
                  {t("openSafetyGuide")} →
                </button>
              </div>
              <button onClick={dismissSafetyCard} className="shrink-0 text-muted-foreground hover:text-foreground transition-colors mt-0.5" aria-label={t("dismiss")}>
                <X className="h-4 w-4" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Commission coming soon */}
        {marketplaceType === "commission" && <CommissionComingSoon t={t} />}

        {/* Buy / Rent content */}
        {marketplaceType !== "commission" && (
          <AnimatePresence mode="popLayout">

            {/* ── Editorial sections (buy + all + no search) ─────────── */}
            {showEditorial && (
              <motion.div key="editorial" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex flex-col gap-10">

                {/* Upcoming events — shown only when there are some */}
                {events.length > 0 && (
                  <section data-testid="home-events">
                    <div className="flex items-center justify-between mb-4 px-1">
                      <h2 className="type-heading text-foreground">{t("events_upcoming")}</h2>
                      <Link href="/events" className="flex items-center gap-1 type-body font-bold text-primary">
                        {t("viewAll")} <ChevronRight className="h-4 w-4" />
                      </Link>
                    </div>
                    <div className="flex gap-3 overflow-x-auto no-scrollbar pb-2 -mx-1 px-1 snap-x snap-mandatory">
                      {events.slice(0, 6).map((e) => <EventCard key={e.id} event={e} compact />)}
                    </div>
                  </section>
                )}

                {/* Featured Spotlight carousel — curated by admins */}
                {!loading && spotlightListings.length > 0 && (
                  <section>
                    <div className="flex items-center gap-2 mb-5 px-1">
                      <div className="h-7 w-7 rounded-lg bg-gold flex items-center justify-center shrink-0">
                        <Sparkles className="h-3.5 w-3.5 text-on-pastel" />
                      </div>
                      <h2 className="type-heading text-foreground">{t("featuredSpotlight", "Featured Spotlight")}</h2>
                    </div>
                    <div className="flex gap-4 overflow-x-auto no-scrollbar pb-2 -mx-1 px-1 snap-x snap-mandatory">
                      {spotlightListings.map((item, i) => (
                        <motion.div
                          key={item.id}
                          initial={{ opacity: 0, y: 16 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: i * 0.05 }}
                          className="shrink-0 w-[220px] snap-start"
                        >
                          <Link href={`/item/${item.id}`}>
                            <div className="relative rounded-3xl overflow-hidden aspect-[4/5] shadow-[0_10px_30px_hsl(var(--gold)/0.3)] ring-2 ring-gold cursor-pointer group">
                              <img src={getThumbUrl(item.images[0])} alt={item.title} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                              <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent" />
                              <div className="absolute top-2.5 left-2.5 flex items-center gap-1 bg-gold text-on-pastel text-[10px] font-black px-2 py-1 rounded-full shadow">
                                <Sparkles className="h-2.5 w-2.5" /> {t("home_spotlight")}
                              </div>
                              <div className="absolute bottom-0 left-0 right-0 p-3.5">
                                <p className="text-white font-bold text-sm leading-snug line-clamp-2">{item.title}</p>
                                {item.price && (
                                  <p className="text-white/90 font-black text-base mt-1"><Price value={item.price} /></p>
                                )}
                              </div>
                            </div>
                          </Link>
                        </motion.div>
                      ))}
                    </div>
                  </section>
                )}

                {!loading && typeFiltered.length === 0 && (
                  <div className="flex flex-col items-center justify-center py-24 text-center">
                    <Sparkles className="h-12 w-12 text-primary/25 mb-4" />
                    <p className="text-lg font-bold text-foreground mb-1">{t("noListingsYet")}</p>
                    <p className="text-sm text-muted-foreground mb-6">{t("beFirstToList")}</p>
                    <Link href="/sell">
                      <button className="px-6 py-3 rounded-2xl btn-lavender text-sm font-bold">
                        {t("sellBtn")}
                      </button>
                    </Link>
                  </div>
                )}

                {/* One list of the newest items (a second "featured" list showed the same ones). */}
                {(loading || newArrivals.length > 0) && (
                  <section>
                    <SectionHeader title={t("newArrivals")} count={newArrivals.length} t={t} />
                    {loading ? <SkeletonGrid count={8} /> : (
                      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
                        {newArrivals.map((item, i) => (
                          <motion.div key={item.id} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.035 }}>
                            <ListingCard listing={item} index={i} />
                          </motion.div>
                        ))}
                      </div>
                    )}
                  </section>
                )}
              </motion.div>
            )}

            {/* ── Filtered grid ─────────────────────────────────────── */}
            {!showEditorial && (
              <motion.div key="filtered" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>

                {/* Result header */}
                <div className="flex items-center justify-between mb-5 px-1">
                  <div className="flex items-center gap-2">
                    {activeType && (
                      <div className={`h-7 w-7 rounded-lg flex items-center justify-center ${activeType.iconBg}`}>
                        <activeType.icon className="h-3.5 w-3.5" />
                      </div>
                    )}
                    <p className="type-heading text-foreground">
                      {activeCat && activeCategory !== "all"
                        ? t(activeCat.tKey)
                        : t(activeType?.tKey || "typeBuy")}
                    </p>
                    {!loading && (
                      <span className="text-sm font-bold text-muted-foreground ml-1">
                        · {filtered.length} {filtered.length === 1 ? t("item") : t("items")}
                      </span>
                    )}
                  </div>
                  <button
                    onClick={() => { setQuery(""); setActiveCategory("all"); }}
                    className="text-xs font-bold text-primary bg-primary/10 hover:bg-primary/20 px-3 py-1.5 rounded-full transition-colors"
                  >
                    {t("clearFilters")}
                  </button>
                </div>

                {loading ? (
                  <SkeletonGrid count={8} />
                ) : filtered.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-24 text-center">
                    <Search className="h-12 w-12 text-muted-foreground/25 mb-4" />
                    <p className="text-lg font-bold text-foreground mb-1">{t("noItemsFound")}</p>
                    <p className="text-sm text-muted-foreground">{t("tryDifferentSearch")}</p>
                    <button
                      onClick={() => { setQuery(""); setActiveCategory("all"); }}
                      className="mt-4 px-5 py-2.5 rounded-2xl bg-primary/10 text-primary text-sm font-bold hover:bg-primary/20 transition-colors"
                    >
                      {t("clearFilters")}
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
                    {filtered.map((item, i) => (
                      <motion.div key={item.id} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.035, duration: 0.25 }}>
                        <ListingCard listing={item} index={i} />
                      </motion.div>
                    ))}
                  </div>
                )}
                {/* Home only holds the newest listings; the catalog searches all of them. */}
                {!loading && (
                  <div className="flex justify-center pt-6">
                    <button
                      type="button"
                      onClick={openCatalog}
                      data-testid="home-search-catalog"
                      className="h-11 px-6 rounded-2xl bg-primary/10 text-primary text-sm font-black hover:bg-primary/20 transition-colors"
                    >
                      {t("home_search_all")}
                    </button>
                  </div>
                )}
              </motion.div>
            )}

          </AnimatePresence>
        )}
        </div>
      </div>
    </div>
  );
}
