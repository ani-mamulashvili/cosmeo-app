import { useState, useEffect, useMemo, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Search, SlidersHorizontal, X, ArrowUpDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import ListingCard from "@/components/ListingCard";
import CityPicker from "@/components/CityPicker";
import { api } from "@/lib/api";
import { useTranslation } from "react-i18next";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import HeaderControls from "@/components/HeaderControls";
import Price, { LariAdornment } from "@/components/Price";
import { BRAND_OPTIONS } from "@/pages/marketplace/sell/sellOptions";
import ListingCardSkeleton from "@/components/ListingCardSkeleton";

// Standard sizes buyers can filter by (the same as in the Sell form).
const FILTER_SIZES = ["XS", "S", "M", "L", "XL", "2XL"];
// Listings loaded per page ("Show more" loads the next page; server max 100).
const PAGE_SIZE = 24;
// Catalog order (sorted on the server).
const SORTS = [
  { id: "newest",     labelKey: "sort_newest" },
  { id: "price_asc",  labelKey: "sort_price_asc" },
  { id: "price_desc", labelKey: "sort_price_desc" },
];

// The catalog can be opened with ?search=… or ?category=… (e.g. from Home).
function readUrlParams() {
  try {
    const p = new URLSearchParams(window.location.search);
    return { search: (p.get("search") || "").slice(0, 100), category: p.get("category") || "" };
  } catch {
    return { search: "", category: "" };
  }
}

export default function Browse() {
  const { t } = useTranslation();
  const [urlParams] = useState(readUrlParams);
  const [search, setSearch] = useState(urlParams.search);
  const [debouncedSearch, setDebouncedSearch] = useState(urlParams.search);
  const [activeFilter, setActiveFilter] = useState("all");
  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  // The first page couldn't be loaded: say so instead of keeping the previous
  // results on screen (N2). "Try again" bumps reloadKey to load it again.
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  // Only the newest request may fill the list (an older, slower answer for a
  // previous search must not overwrite it).
  const requestRef = useRef(0);

  const [filterOpen, setFilterOpen] = useState(false);
  useEscapeKey(filterOpen, () => setFilterOpen(false));
  const [cityFilter, setCityFilter] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [appliedCity, setAppliedCity] = useState("");
  const [appliedMaxPrice, setAppliedMaxPrice] = useState("");
  // Size and brand: filtered on the server.
  const [sizeFilter, setSizeFilter] = useState("");
  const [brandFilter, setBrandFilter] = useState("");
  const [appliedSize, setAppliedSize] = useState("");
  const [appliedBrand, setAppliedBrand] = useState("");
  const [sort, setSort] = useState("newest");

  const FILTERS = [
    { id: "all",      label: t("all")      },
    { id: "rentals",  label: t("rentals")  },
    { id: "sale",     label: t("forSale")  },
    { id: "under50",  label: t("under50")  },
    { id: "ships",    label: t("filter_ships") },
    { id: "costumes", label: t("costumes") },
    { id: "props",    label: t("props")    },
  ];

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 400);
    return () => clearTimeout(timer);
  }, [search]);

  // Every filter is applied by the server, so the results cover the whole
  // catalog, not just the listings loaded so far.
  const queryParams = useMemo(() => {
    const params = { search: debouncedSearch };
    if (urlParams.category) params.category = urlParams.category;
    if (activeFilter === "rentals")  params.filter = "rentals";
    if (activeFilter === "sale")     params.filter = "sale";
    if (activeFilter === "under50")  params.filter = "under50";
    if (activeFilter === "ships")    params.ships = "1";
    // Listings store costumes under the "outfit" category (see Sell.jsx).
    if (activeFilter === "costumes") params.category = "outfit";
    if (activeFilter === "props")    params.category = "prop";
    if (appliedSize)  params.size = appliedSize;
    if (appliedBrand) params.brand = appliedBrand;
    if (appliedCity)  params.city = appliedCity;
    if (appliedMaxPrice) params.max_price = appliedMaxPrice;
    if (sort !== "newest") params.sort = sort;
    return params;
  }, [debouncedSearch, urlParams.category, activeFilter, appliedSize, appliedBrand, appliedCity, appliedMaxPrice, sort]);

  useEffect(() => {
    async function fetchFirstPage() {
      const req = ++requestRef.current;
      setLoading(true);
      try {
        const data = await api.listings.list({ ...queryParams, limit: PAGE_SIZE, offset: 0 });
        if (req !== requestRef.current) return;
        setListings(data || []);
        setHasMore((data || []).length === PAGE_SIZE);
        setLoadFailed(false);
      } catch (err) {
        if (req !== requestRef.current) return;
        console.error("Failed to fetch listings", err);
        setListings([]);
        setHasMore(false);
        setLoadFailed(true);
      } finally {
        if (req === requestRef.current) setLoading(false);
      }
    }
    fetchFirstPage();
    window.addEventListener("kosmeo:listingChanged", fetchFirstPage);
    return () => window.removeEventListener("kosmeo:listingChanged", fetchFirstPage);
  }, [queryParams, reloadKey]);

  async function loadMore() {
    if (loadingMore || !hasMore) return;
    const req = requestRef.current;
    setLoadingMore(true);
    try {
      const data = await api.listings.list({ ...queryParams, limit: PAGE_SIZE, offset: listings.length });
      if (req !== requestRef.current) return;
      setListings((prev) => {
        const seen = new Set(prev.map((l) => l.id));
        return [...prev, ...(data || []).filter((l) => !seen.has(l.id))];
      });
      setHasMore((data || []).length === PAGE_SIZE);
    } catch (err) {
      console.error("Failed to load more listings", err);
    } finally {
      setLoadingMore(false);
    }
  }

  const displayed = listings;

  const activeAdvCount = [appliedCity, appliedMaxPrice, appliedSize, appliedBrand].filter(Boolean).length;
  const hasActiveAdvFilters = activeAdvCount > 0;

  function applyFilters() {
    setAppliedCity(cityFilter);
    setAppliedMaxPrice(maxPrice);
    setAppliedSize(sizeFilter);
    setAppliedBrand(brandFilter);
    setFilterOpen(false);
  }

  function resetFilters() {
    setCityFilter("");
    setMaxPrice("");
    setAppliedCity("");
    setAppliedMaxPrice("");
    setSizeFilter("");
    setBrandFilter("");
    setAppliedSize("");
    setAppliedBrand("");
    setFilterOpen(false);
  }

  return (
    <div className="flex flex-col min-h-full bg-background">

      {/* ── Sticky header ──────────────────────────────────────────── */}
      <div className="sticky top-0 z-30 bg-card/95 backdrop-blur-xl pb-4 pt-12 md:pt-6 px-4 rounded-b-3xl" style={{ boxShadow: "0 4px 20px rgba(93,77,186,0.05)" }}>
        <div className="md:max-w-6xl md:mx-auto">
        <div className="flex items-center justify-between gap-2 mb-5">
          <h1 className="type-title text-foreground min-w-0 truncate max-[339px]:text-lg">{t("discover")}</h1>
          <HeaderControls />
        </div>

        <div className="flex items-center gap-3 mb-5">
          <div className="relative flex-1">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-primary" />
            <Input
              placeholder={t("searchBrowsePlaceholder")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-12 bg-card card-shadow border-none h-14 rounded-2xl text-base font-medium placeholder:text-muted-foreground"
              data-testid="input-browse-search"
            />
          </div>
          <button
            onClick={() => setFilterOpen(true)}
            className={`relative h-14 w-14 rounded-2xl shrink-0 bg-card card-shadow border-none flex items-center justify-center transition-colors ${
              hasActiveAdvFilters ? "text-primary-foreground bg-primary shadow-[0_4px_16px_hsl(var(--lavender)/0.45)]" : "text-primary"
            }`}
            data-testid="btn-filters"
            aria-label={t("filterTitle")}
            aria-expanded={filterOpen}
          >
            <SlidersHorizontal className="h-6 w-6" />
            {hasActiveAdvFilters && (
              <span className="absolute -top-1 -right-1 h-4 w-4 rounded-full bg-secondary text-secondary-foreground text-[9px] font-black flex items-center justify-center">
                {activeAdvCount}
              </span>
            )}
          </button>
        </div>

        {/* ── Filter chips: one scrolling row with room for their edges ── */}
        <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 py-1.5" role="tablist">
          {FILTERS.map(f => {
            const active = activeFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveFilter(f.id)}
                className={`shrink-0 h-10 px-4 rounded-full text-[13px] font-bold whitespace-nowrap border transition-colors ${
                  active
                    ? "bg-primary border-primary text-primary-foreground shadow-[0_4px_16px_hsl(var(--lavender)/0.45)]"
                    : "bg-card border-border/70 text-foreground hover:bg-muted"
                }`}
                data-testid={`filter-${f.id}`}
              >
                {f.label}
              </button>
            );
          })}
        </div>
        </div>
      </div>

      {/* ── Grid ──────────────────────────────────────────────────── */}
      <div className="flex-1 p-4 pt-6 md:max-w-6xl md:mx-auto md:w-full">
        <div className="flex items-center justify-between gap-3 mb-4 px-1">
          {loadFailed && !loading ? <span /> : (
            <p className="text-sm text-muted-foreground font-bold">
              {displayed.length}{hasMore ? "+" : ""} {displayed.length === 1 && !hasMore ? t("result") : t("results")}
            </p>
          )}
          {/* Sort: a plain native picker — easy on phones */}
          <label className="relative flex items-center gap-1.5 h-9 pl-3 pr-3 rounded-full bg-card border border-border/70 text-[13px] font-bold text-foreground">
            <ArrowUpDown className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
            <span className="sr-only">{t("sort_label")}</span>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="appearance-none bg-transparent outline-none cursor-pointer pr-0.5 self-stretch"
              data-testid="browse-sort"
            >
              {SORTS.map((o) => <option key={o.id} value={o.id}>{t(o.labelKey)}</option>)}
            </select>
          </label>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 pb-12">
          {loading ? (
            Array.from({ length: 6 }).map((_, i) => (
              <ListingCardSkeleton key={i} />
            ))
          ) : loadFailed ? (
            <div className="col-span-2 sm:col-span-3 lg:col-span-4 py-20 flex flex-col items-center gap-3 text-center" role="alert">
              <p className="text-lg font-black text-foreground">{t("browse_load_failed")}</p>
              <p className="max-w-sm text-sm font-medium text-muted-foreground">{t("item_load_failed_body")}</p>
              <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="mt-2 rounded-2xl btn-lavender px-5 py-2.5 text-sm font-bold">
                {t("item_retry")}
              </button>
            </div>
          ) : displayed.length > 0 ? (
            displayed.map((listing, i) => (
              <ListingCard key={listing.id} listing={listing} index={i} />
            ))
          ) : (
            <div className="col-span-2 sm:col-span-3 lg:col-span-4 py-20 text-center text-muted-foreground font-medium">
              <p>{t("noResults")}</p>
              {hasActiveAdvFilters && (
                <button type="button" onClick={resetFilters} className="mt-3 text-sm font-bold text-primary hover:opacity-80">
                  {t("browse_clear_filters")}
                </button>
              )}
            </div>
          )}
        </div>
        {!loading && hasMore && (
          <div className="flex justify-center pb-16 -mt-6">
            <button
              type="button"
              onClick={loadMore}
              disabled={loadingMore}
              data-testid="browse-load-more"
              className="h-12 px-8 rounded-2xl bg-primary/10 text-primary text-sm font-black hover:bg-primary/20 disabled:opacity-60 transition-colors"
            >
              {loadingMore ? t("browse_loading") : t("browse_show_more")}
            </button>
          </div>
        )}
      </div>

      {/* ── Filter Sheet ──────────────────────────────────────────── */}
      <AnimatePresence>
        {filterOpen && (
          <>
            <motion.div
              key="filter-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setFilterOpen(false)}
              className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50"
            />

            <motion.div
              key="filter-sheet"
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", damping: 30, stiffness: 300 }}
              className="fixed bottom-0 left-0 right-0 max-w-[430px] md:max-w-lg mx-auto z-50 bg-card rounded-t-[2rem] shadow-2xl"
            >
              {/* Handle */}
              <div className="flex justify-center pt-3 pb-1">
                <div className="w-10 h-1.5 rounded-full bg-muted-foreground/20" />
              </div>

              <div className="px-6 pt-2 pb-10">
                {/* Header */}
                <div className="flex items-center justify-between mb-6">
                  <h3 className="type-heading text-foreground">{t("filterTitle")}</h3>
                  <button
                    onClick={() => setFilterOpen(false)}
                    className="h-9 w-9 rounded-full bg-muted flex items-center justify-center"
                  >
                    <X className="h-4 w-4 text-muted-foreground" />
                  </button>
                </div>

                {/* Size */}
                <div className="mb-5">
                  <label className="text-xs font-black text-muted-foreground uppercase tracking-widest mb-2 block">
                    {t("sl_size")}
                  </label>
                  <div className="flex gap-2">
                    {FILTER_SIZES.map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setSizeFilter(sizeFilter === sz ? "" : sz)}
                        aria-pressed={sizeFilter === sz}
                        className={`flex-1 h-11 rounded-xl text-sm font-black transition-colors ${
                          sizeFilter === sz ? "bg-primary text-primary-foreground" : "bg-primary/10 text-primary hover:bg-primary/20"
                        }`}
                        data-testid={`filter-size-${sz}`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Brand */}
                <div className="mb-5">
                  <label className="text-xs font-black text-muted-foreground uppercase tracking-widest mb-2 block">
                    {t("brandLabel")}
                  </label>
                  <select
                    value={brandFilter}
                    onChange={(e) => setBrandFilter(e.target.value)}
                    className="w-full h-12 rounded-xl bg-muted border-none px-4 text-sm font-bold text-foreground outline-none focus:ring-2 focus:ring-primary/25"
                    data-testid="filter-brand"
                  >
                    <option value="">{t("filter_any_brand")}</option>
                    {BRAND_OPTIONS.map((b) => <option key={b.id} value={b.id}>{t(b.labelKey)}</option>)}
                  </select>
                </div>

                {/* City */}
                <div className="mb-5">
                  <label className="text-xs font-black text-muted-foreground uppercase tracking-widest mb-2 block">
                    {t("cityFilter")}
                  </label>
                  <CityPicker
                    value={cityFilter}
                    onChange={setCityFilter}
                    showAny
                    allowOther={false}
                  />
                </div>

                {/* Max Price */}
                <div className="mb-8">
                  <label className="text-xs font-black text-muted-foreground uppercase tracking-widest mb-2 block">
                    {t("maxPrice")}
                  </label>
                  <div className="relative">
                    <LariAdornment className="text-primary" />
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={maxPrice}
                      onChange={e => setMaxPrice(e.target.value)}
                      placeholder="500"
                      className="w-full h-12 rounded-xl bg-muted border-none pl-4 pr-14 text-base font-bold text-foreground outline-none focus:ring-2 focus:ring-primary/25 placeholder:text-muted-foreground placeholder:font-normal"
                    />
                  </div>
                  <div className="flex gap-2 mt-2">
                    {[50, 100, 200, 500].map(v => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setMaxPrice(String(v))}
                        className={`flex-1 py-1.5 rounded-xl text-xs font-black transition-colors ${
                          maxPrice === String(v)
                            ? "bg-primary text-primary-foreground"
                            : "bg-primary/10 text-primary hover:bg-primary/20"
                        }`}
                      >
                        <Price value={v} />
                      </button>
                    ))}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex gap-3">
                  <Button
                    type="button"
                    onClick={resetFilters}
                    variant="outline"
                    className="flex-1 h-14 rounded-2xl border-border font-bold text-base"
                  >
                    {t("resetFilters")}
                  </Button>
                  <Button
                    type="button"
                    onClick={applyFilters}
                    className="flex-[2] h-14 rounded-2xl btn-lavender font-bold text-base"
                  >
                    {t("applyFilters")}
                  </Button>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
