// Admin dashboard → Waitlist: people waiting for access; send a sign-up
// link or a VIP invite.

import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { Star, RefreshCw, Mail, TrendingUp } from "lucide-react";
import { api } from "@/lib/api";
import { fmtDate } from "@/pages/admin/adminUi";

export function WaitlistTab() {
  const [rows, setRows]       = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState(null);
  const [busy, setBusy]       = useState(null); // "<id>-link" | "<id>-vip"

  async function fetchWaitlist() {
    setLoading(true);
    setError(null);
    try { setRows(await api.admin.waitlist()); }
    catch (err) { setError(err.message); }
    finally { setLoading(false); }
  }

  useEffect(() => { fetchWaitlist(); }, []);

  function patchRow(updated) {
    setRows(prev => prev.map(r => r.id === updated.id ? updated : r));
  }

  async function handleSendLink(row) {
    setBusy(`${row.id}-link`);
    try { patchRow(await api.admin.sendWaitlistLink(row.id)); }
    catch (err) { alert(err.message); }
    finally { setBusy(null); }
  }

  async function handleVipInvite(row) {
    setBusy(`${row.id}-vip`);
    try { patchRow(await api.admin.sendWaitlistVipInvite(row.id)); }
    catch (err) { alert(err.message); }
    finally { setBusy(null); }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="flex flex-col gap-5"
    >
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-2xl bg-gradient-to-br from-violet-500 to-purple-600 flex items-center justify-center shadow-md shadow-violet-200">
            <TrendingUp size={18} className="text-white" />
          </div>
          <div>
            <h2 className="text-[17px] font-black text-foreground leading-tight">მოლოდინის სია</h2>
            <p className="text-[12px] text-muted-foreground font-medium">გაშვებამდე დარეგისტრირებულები</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 rounded-2xl bg-card border border-violet-200 dark:border-violet-900/60 px-4 py-2.5 shadow-sm">
            <span className="text-[11px] font-bold text-violet-500 uppercase tracking-wide">სულ გამომწერი</span>
            <span className="text-[22px] font-black text-violet-600 leading-none tabular-nums">
              {loading ? "—" : rows.length}
            </span>
          </div>
          <button
            onClick={fetchWaitlist}
            disabled={loading}
            className="h-10 w-10 rounded-xl border border-border bg-card flex items-center justify-center text-muted-foreground hover:text-foreground hover:border-violet-300 transition-all disabled:opacity-50 active:scale-95"
          >
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
          </button>
        </div>
      </div>

      {/* Table card */}
      <div className="rounded-2xl border border-border bg-card overflow-hidden shadow-sm">
        {loading ? (
          <div className="flex items-center justify-center py-20 text-muted-foreground text-[13px] font-medium gap-2">
            <span className="h-4 w-4 rounded-full border-2 border-violet-400 border-t-transparent animate-spin" />
            Loading…
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center py-20 gap-2 text-rose-500">
            <p className="text-[13px] font-medium">{error}</p>
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 gap-2 text-muted-foreground">
            <Mail size={28} className="opacity-30" />
            <p className="text-[13px] font-medium">ჯერ არავინ დარეგისტრირებულა.</p>
          </div>
        ) : (
          <>
            {/* Table header */}
            <div className="grid grid-cols-[1fr_auto_auto] gap-4 px-5 py-3 border-b border-border bg-muted/40">
              <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">ელ-ფოსტა</span>
              <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider text-right">თარიღი</span>
              <span className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider text-right">მოქმედება</span>
            </div>

            {/* Rows */}
            <div className="divide-y divide-border/60">
              {rows.map((row, i) => {
                const linkBusy = busy === `${row.id}-link`;
                const vipBusy  = busy === `${row.id}-vip`;

                return (
                  <motion.div
                    key={row.id ?? row.email}
                    initial={{ opacity: 0, x: -6 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.15, delay: Math.min(i * 0.02, 0.3) }}
                    className="grid grid-cols-[1fr_auto_auto] gap-4 items-center px-5 py-3 hover:bg-violet-50/40 dark:hover:bg-violet-900/10 transition-colors"
                  >
                    {/* Email */}
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="h-7 w-7 rounded-full bg-gradient-to-br from-violet-400 to-purple-500 flex items-center justify-center shrink-0">
                        <span className="text-white text-[10px] font-black">
                          {row.email.charAt(0).toUpperCase()}
                        </span>
                      </div>
                      <span className="text-[13.5px] font-semibold text-foreground truncate">{row.email}</span>
                    </div>

                    {/* Signed up date */}
                    <span className="text-[12px] text-muted-foreground font-medium text-right whitespace-nowrap">
                      {fmtDate(row.created_at) ?? "—"}
                    </span>

                    {/* Action buttons */}
                    <div className="flex items-center gap-1.5 justify-end">
                      {/* Send Link — hidden once VIP-invited */}
                      {!row.vip_invited && (
                        row.link_sent ? (
                          <span className="text-[11px] font-semibold text-slate-400 bg-slate-100 border border-slate-200 dark:bg-slate-800 dark:text-slate-500 dark:border-slate-700 rounded-lg px-2.5 py-1 whitespace-nowrap">
                            გაგზავნილია ✓
                          </span>
                        ) : (
                          <button
                            onClick={() => handleSendLink(row)}
                            disabled={!!busy}
                            className="flex items-center gap-1 text-[11.5px] font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 border border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:hover:bg-slate-700 dark:border-slate-700 rounded-lg px-2.5 py-1 transition-all disabled:opacity-50 active:scale-95 whitespace-nowrap"
                          >
                            {linkBusy
                              ? <span className="h-3 w-3 rounded-full border-2 border-slate-400 border-t-transparent animate-spin" />
                              : <Mail size={11} />
                            }
                            ბმულის გაგზავნა
                          </button>
                        )
                      )}

                      {/* VIP Invite */}
                      {row.vip_invited ? (
                        <span
                          title={fmtDate(row.vip_invited_at) ?? ""}
                          className="text-[11px] font-semibold text-violet-400 bg-violet-50 border border-violet-200 dark:bg-violet-900/30 dark:border-violet-800 rounded-lg px-2.5 py-1 whitespace-nowrap cursor-default"
                        >
                          VIP ✓
                        </span>
                      ) : (
                        <button
                          onClick={() => handleVipInvite(row)}
                          disabled={!!busy}
                          className="flex items-center gap-1 text-[11.5px] font-bold text-white bg-gradient-to-r from-violet-500 to-purple-600 hover:opacity-90 rounded-lg px-2.5 py-1 shadow-sm shadow-violet-200 transition-all disabled:opacity-50 active:scale-95 whitespace-nowrap"
                        >
                          {vipBusy
                            ? <span className="h-3 w-3 rounded-full border-2 border-white border-t-transparent animate-spin" />
                            : <Star size={11} />
                          }
                          VIP მოწვევა
                        </button>
                      )}
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </motion.div>
  );
}
