// Admin dashboard → Invites: make invite codes (how many sign-ups, for how
// many days), see how often each was used, copy its link, switch it off.
// Personal one-person codes are also made automatically when the Waitlist tab
// sends a VIP invite. Admin screens are Georgian only.
import { useEffect, useState } from "react";
import { Ticket, Copy, Power, Plus, RefreshCw } from "lucide-react";
import { api } from "@/lib/api";
import { formatDate, ActionBtn } from "@/pages/admin/adminUi";

export function InvitesTab({ toast }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [maxUses, setMaxUses] = useState("1");
  const [days, setDays] = useState("30");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(null);

  async function load() {
    setLoading(true);
    try { setRows(await api.admin.invites.list()); }
    catch (err) { toast({ title: "ჩატვირთვა ვერ მოხერხდა", description: err.message, variant: "destructive" }); }
    finally { setLoading(false); }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- load once
  useEffect(() => { load(); }, []);

  const link = (code) => `${window.location.origin}/invite/${code}`;

  async function create(e) {
    e.preventDefault();
    setBusy("create");
    try {
      const row = await api.admin.invites.create({ max_uses: maxUses || null, expires_days: days || null, note });
      setRows((prev) => [row, ...prev]);
      setNote("");
      try { await navigator.clipboard.writeText(link(row.code)); toast({ title: "კოდი შეიქმნა — ბმული დაკოპირდა" }); }
      catch { toast({ title: "კოდი შეიქმნა" }); }
    } catch (err) {
      toast({ title: "შეცდომა", description: err.message, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  }

  async function deactivate(row) {
    setBusy(row.id);
    try {
      const updated = await api.admin.invites.deactivate(row.id);
      setRows((prev) => prev.map((r) => (r.id === row.id ? updated : r)));
      toast({ title: "კოდი გამოირთო" });
    } catch (err) {
      toast({ title: "შეცდომა", description: err.message, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  }

  async function copy(row) {
    try { await navigator.clipboard.writeText(link(row.code)); toast({ title: "ბმული დაკოპირდა" }); }
    catch { toast({ title: link(row.code) }); }
  }

  const stateOf = (r) => {
    if (!r.is_active) return ["გამორთული", "bg-muted text-muted-foreground"];
    if (r.expires_at && r.expires_at <= new Date().toISOString()) return ["ვადაგასული", "bg-muted text-muted-foreground"];
    if (r.max_uses != null && r.uses >= r.max_uses) return ["ამოწურული", "bg-muted text-muted-foreground"];
    return ["აქტიური", "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400"];
  };
  const field = "h-9 rounded-xl border border-border bg-card px-2.5 text-[13px] font-medium text-foreground";

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={create} className="bg-card border border-border rounded-2xl p-4 flex flex-wrap items-end gap-3" data-testid="invite-create-form">
        <label className="flex flex-col gap-1 text-[12px] font-bold text-muted-foreground">
          რამდენი რეგისტრაცია
          <select value={maxUses} onChange={(e) => setMaxUses(e.target.value)} className={field}>
            <option value="1">1 (პირადი)</option>
            <option value="5">5</option>
            <option value="20">20</option>
            <option value="100">100</option>
            <option value="">შეუზღუდავი</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-[12px] font-bold text-muted-foreground">
          რამდენ დღეს მოქმედებს
          <select value={days} onChange={(e) => setDays(e.target.value)} className={field}>
            <option value="7">7</option>
            <option value="30">30</option>
            <option value="90">90</option>
            <option value="">ვადის გარეშე</option>
          </select>
        </label>
        <label className="flex flex-1 min-w-[160px] flex-col gap-1 text-[12px] font-bold text-muted-foreground">
          შენიშვნა (ვისთვის)
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="მაგ. ფესტივალის მონაწილეები" className={field} />
        </label>
        <ActionBtn icon={<Plus size={14} />} label="კოდის შექმნა" color="btn-lavender" busy={busy === "create"} onClick={create} testId="button-create-invite" />
        <button type="button" onClick={load} aria-label="განახლება" className="h-9 w-9 rounded-xl bg-muted flex items-center justify-center hover:bg-muted/70">
          <RefreshCw size={14} className={loading ? "animate-spin text-primary" : "text-muted-foreground"} />
        </button>
      </form>

      {loading ? (
        <div className="h-24 bg-card rounded-2xl border border-border animate-pulse" />
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center py-16 text-center">
          <Ticket size={36} className="text-muted-foreground/30 mb-3" />
          <p className="text-[14px] font-bold text-muted-foreground">მოწვევის კოდები ჯერ არ არის</p>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {rows.map((r) => {
            const [label, cls] = stateOf(r);
            return (
              <div key={r.id} className="bg-card border border-border rounded-2xl p-3.5 flex flex-wrap items-center gap-3" data-testid={`invite-${r.id}`}>
                <code className="font-mono font-black text-[14px] text-foreground">{r.code}</code>
                <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${cls}`}>{label}</span>
                <span className="text-[12px] text-muted-foreground font-medium">
                  {r.uses}{r.max_uses != null ? ` / ${r.max_uses}` : ""} რეგისტრაცია
                  {r.expires_at ? ` · ${formatDate(r.expires_at)}-მდე` : ""}
                  {r.note ? ` · ${r.note}` : ""}
                </span>
                <div className="ml-auto flex gap-2">
                  <ActionBtn icon={<Copy size={14} />} label="ბმული" color="bg-muted hover:bg-muted/70 text-foreground border border-border" busy={false} onClick={() => copy(r)} testId={`button-copy-invite-${r.id}`} />
                  {r.is_active && (
                    <ActionBtn icon={<Power size={14} />} label="გამორთვა" color="bg-red-100 hover:bg-red-200 text-red-700 border border-red-300 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800" busy={busy === r.id} onClick={() => deactivate(r)} testId={`button-deactivate-invite-${r.id}`} />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
