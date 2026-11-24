// Admin dashboard → Overview: the quick moderation queue.

import { useState, useEffect } from "react";
import { ShieldCheck, Trash2, CheckCircle2, AlertTriangle, RefreshCw } from "lucide-react";
import { api } from "@/lib/api";
import { getThumbUrl } from "@/lib/imageUtils";
import { useConfirm, confirmDeleteListing, formatDate, ActionBtn } from "@/pages/admin/adminUi";

export function QuickModerationTab({ toast }) {
  const [confirmEl, ask] = useConfirm();
  const [listings, setListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);

  async function load() {
    setLoading(true);
    try {
      const [reported, pending] = await Promise.all([
        api.admin.listings({ filter: "reported" }),
        api.admin.listings({ filter: "pending" }),
      ]);
      const merged = [...reported, ...pending].filter(
        (l, i, arr) => arr.findIndex(x => x.id === l.id) === i
      );
      setListings(merged);
    } catch (err) {
      toast({ title: "ჩატვირთვა ვერ მოხერხდა", description: err.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional: runs only when the listed values change
  useEffect(() => { load(); }, []);

  async function approve(l) {
    setBusyId(l.id + "-approve");
    try {
      await api.admin.approveListing(l.id);
      setListings(prev => prev.filter(x => x.id !== l.id));
      toast({ title: "დამტკიცებულია" });
    } catch (err) {
      toast({ title: "შეცდომა", description: err.message, variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  }

  async function remove(l) {
    if (!(await ask(confirmDeleteListing(l.title)))) return;
    setBusyId(l.id + "-delete");
    try {
      await api.admin.deleteListing(l.id);
      setListings(prev => prev.filter(x => x.id !== l.id));
      toast({ title: "განცხადება წაშლილია" });
    } catch (err) {
      toast({ title: "შეცდომა", description: err.message, variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  }

  async function warnSeller(l) {
    setBusyId(l.id + "-warn");
    try {
      const res = await api.admin.warnUser(l.seller_id);
      toast({ title: `გაფრთხილება გაცემულია — @${res.user.username}-ს ${res.user.warning_count} გაფრთხილება ჰყავს` });
    } catch (err) {
      toast({ title: "შეცდომა", description: err.message, variant: "destructive" });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {confirmEl}
      <div className="flex items-center justify-between">
        <h3 className="text-[15px] font-black text-foreground">სასწრაფო მოდერაცია</h3>
        <button onClick={load} className="h-8 w-8 rounded-xl bg-muted flex items-center justify-center hover:bg-muted/70 transition-colors">
          <RefreshCw size={14} className={loading ? "animate-spin text-primary" : "text-muted-foreground"} />
        </button>
      </div>

      {loading ? (
        <div className="flex flex-col gap-3">{[1, 2, 3].map(i => <div key={i} className="h-20 bg-card rounded-2xl border border-border animate-pulse" />)}</div>
      ) : listings.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center bg-card border border-border rounded-2xl">
          <ShieldCheck size={32} className="text-emerald-400 mb-3" />
          <p className="text-[14px] font-bold text-muted-foreground">ყველაფერი წმინდაა — მოსანახავი არაფერია</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {listings.map(l => (
            <div key={l.id} className="bg-card border border-border rounded-2xl p-4 flex items-center gap-4 flex-wrap transition-all hover:border-primary/30">
              <div className="h-14 w-14 rounded-xl bg-muted overflow-hidden shrink-0">
                {l.images?.[0] && <img src={getThumbUrl(l.images[0])} alt={l.title} className="h-full w-full object-cover" />}
              </div>
              <div className="flex-1 min-w-[140px]">
                <p className="font-extrabold text-[13.5px] text-foreground truncate flex items-center gap-2">
                  {l.title}
                  {l.is_flagged && <span className="text-[10px] font-bold bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400 px-1.5 py-0.5 rounded-full">დაფლაგირებული</span>}
                  {l.status === "pending" && <span className="text-[10px] font-bold bg-blue-100 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400 px-1.5 py-0.5 rounded-full">ახალი</span>}
                </p>
                <p className="text-[11.5px] text-muted-foreground font-medium mt-0.5">@{l.seller_username} · {formatDate(l.created_at)}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <ActionBtn icon={<CheckCircle2 size={14} />} label="დამტკიცება" color="bg-emerald-500 hover:bg-emerald-600 text-white" busy={busyId === l.id + "-approve"} onClick={() => approve(l)} testId={`button-quick-approve-${l.id}`} />
                <ActionBtn icon={<AlertTriangle size={14} />} label="გაფრთხილება" color="bg-amber-100 hover:bg-amber-200 text-amber-700 border border-amber-300 dark:bg-amber-900/30 dark:hover:bg-amber-900/50 dark:text-amber-400 dark:border-amber-800" busy={busyId === l.id + "-warn"} onClick={() => warnSeller(l)} testId={`button-quick-warn-${l.id}`} />
                <ActionBtn icon={<Trash2 size={14} />} label="წაშლა" color="bg-red-500 hover:bg-red-600 text-white" busy={busyId === l.id + "-delete"} onClick={() => remove(l)} testId={`button-quick-delete-${l.id}`} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
