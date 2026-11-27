// Admin dashboard → Listings: search, feature, approve and delete listings.

import { useState, useEffect } from "react";
import { Package, Star, Trash2, CheckCircle2, RefreshCw } from "lucide-react";
import { api } from "@/lib/api";
import { getThumbUrl } from "@/lib/imageUtils";
import { useConfirm, confirmDeleteListing, formatDate, ActionBtn } from "@/pages/admin/adminUi";
import { A } from "@/pages/admin/adminText";

export function ListingsTab({ toast }) {
  const [confirmEl, ask] = useConfirm();
  const [filter, setFilter] = useState("all");
  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);

  async function load() {
    setLoading(true);
    try {
      const rows = await api.admin.listings({ filter });
      setListings(rows);
    } catch (err) {
      toast({ title: A("ჩატვირთვა ვერ მოხერხდა"), description: err.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional: runs only when the listed values change
  useEffect(() => { load(); }, [filter]);

  async function toggleFeature(listing) {
    setBusyId(listing.id + "-feature");
    try {
      const res = await api.admin.featureListing(listing.id);
      setListings(prev => prev.map(l => l.id === listing.id ? { ...l, is_featured: res.listing.is_featured } : l));
      toast({ title: res.listing.is_featured ? A("დამატებულია გამორჩეულებში ✨") : A("ამოღებულია გამორჩეულებიდან") });
    } catch (err) {
      toast({ title: A("შეცდომა"), description: err.message, variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  }

  async function approve(listing) {
    setBusyId(listing.id + "-approve");
    try {
      await api.admin.approveListing(listing.id);
      setListings(prev => prev.map(l => l.id === listing.id ? { ...l, status: "active", is_active: true, is_flagged: false } : l));
      toast({ title: A("დამტკიცებულია") });
    } catch (err) {
      toast({ title: A("შეცდომა"), description: err.message, variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  }

  async function remove(listing) {
    if (!(await ask(confirmDeleteListing(listing.title)))) return;
    setBusyId(listing.id + "-delete");
    try {
      await api.admin.deleteListing(listing.id);
      setListings(prev => prev.filter(l => l.id !== listing.id));
      toast({ title: A("განცხადება წაშლილია") });
    } catch (err) {
      toast({ title: A("შეცდომა"), description: err.message, variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {confirmEl}
      <div className="flex items-center gap-2 flex-wrap">
        {[
          { id: "all", label: A("ყველა") },
          { id: "pending", label: A("მოლოდინში") },
          { id: "reported", label: A("საეჭვო") },
        ].map(f => (
          <button
            key={f.id}
            onClick={() => setFilter(f.id)}
            className={`px-3.5 py-1.5 rounded-xl text-[12.5px] font-bold border transition-all duration-200 ${
              filter === f.id ? "bg-primary text-primary-foreground border-primary shadow-sm" : "bg-card text-muted-foreground border-border hover:border-primary/40"
            }`}
          >
            {f.label}
          </button>
        ))}
        <button type="button" onClick={load} aria-label={A("განახლება")} title={A("განახლება")} className="ml-auto h-8 w-8 rounded-xl bg-muted flex items-center justify-center hover:bg-muted/70 transition-colors">
          <RefreshCw size={14} className={loading ? "animate-spin text-primary" : "text-muted-foreground"} />
        </button>
      </div>

      {loading ? (
        <div className="flex flex-col gap-3">
          {[1, 2, 3].map(i => <div key={i} className="h-24 bg-card rounded-2xl border border-border animate-pulse" />)}
        </div>
      ) : listings.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <Package size={36} className="text-muted-foreground/30 mb-3" />
          <p className="text-[14px] font-bold text-muted-foreground">{A("განცხადება არ მოიძებნა")}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {listings.map(l => (
            <div key={l.id} className="bg-card border border-border rounded-2xl p-4 flex items-center gap-4 transition-all hover:border-primary/30">
              <div className="h-16 w-16 rounded-xl bg-muted overflow-hidden shrink-0">
                {l.images?.[0] && <img src={getThumbUrl(l.images[0])} alt={l.title} className="h-full w-full object-cover" />}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-extrabold text-[14px] text-foreground truncate">{l.title}</p>
                  {l.is_featured && (
                    <span className="flex items-center gap-1 text-[10px] font-bold bg-amber-100 text-amber-700 border border-amber-200 dark:bg-amber-900/30 dark:text-amber-400 dark:border-amber-800 px-2 py-0.5 rounded-full">
                      <Star size={10} className="fill-amber-500 text-amber-500" /> {A("გამორჩეული")}
                    </span>
                  )}
                  {l.is_flagged && (
                    <span className="text-[10px] font-bold bg-red-100 text-red-600 border border-red-200 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800 px-2 py-0.5 rounded-full">{A("დაფლაგირებული")}</span>
                  )}
                </div>
                <p className="text-[12px] text-muted-foreground font-medium mt-0.5 flex items-center gap-1">
                  @{l.seller_username}
                  {l.seller_is_banned && <span className="text-red-500 font-bold">{A("(დაბლოკილი)")}</span>}
                  <span>· {formatDate(l.created_at)}</span>
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <ActionBtn
                  icon={<Star size={14} className={l.is_featured ? "fill-current" : ""} />}
                  label={l.is_featured ? A("მოხსნა") : A("გამორჩევა")}
                  color={l.is_featured ? "bg-amber-500 hover:bg-amber-600 text-white" : "bg-amber-100 hover:bg-amber-200 text-amber-700 border border-amber-300 dark:bg-amber-900/30 dark:hover:bg-amber-900/50 dark:text-amber-400 dark:border-amber-800"}
                  busy={busyId === l.id + "-feature"}
                  onClick={() => toggleFeature(l)}
                  testId={`button-feature-${l.id}`}
                />
                {(l.status === "pending" || l.is_flagged) && (
                  <ActionBtn
                    icon={<CheckCircle2 size={14} />}
                    label={A("დამტკიცება")}
                    color="bg-emerald-500 hover:bg-emerald-600 text-white"
                    busy={busyId === l.id + "-approve"}
                    onClick={() => approve(l)}
                    testId={`button-approve-listing-${l.id}`}
                  />
                )}
                <ActionBtn
                  icon={<Trash2 size={14} />}
                  label={A("წაშლა")}
                  color="bg-red-100 hover:bg-red-200 text-red-700 border border-red-300 dark:bg-red-900/30 dark:hover:bg-red-900/50 dark:text-red-400 dark:border-red-800"
                  busy={busyId === l.id + "-delete"}
                  onClick={() => remove(l)}
                  testId={`button-delete-listing-${l.id}`}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
