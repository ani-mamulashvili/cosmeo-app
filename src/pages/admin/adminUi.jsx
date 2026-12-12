// Small building blocks shared by the admin dashboard tabs: confirmation
// dialogs, labels, dates, avatars, buttons and number cards.

import { useState } from "react";
import { motion } from "framer-motion";
import { Ban, Clock } from "lucide-react";
import ConfirmModal from "@/components/ConfirmModal";
import { formatDayAndTime } from "@/lib/dates";
import { A, adminLang } from "@/pages/admin/adminText";

// Promise-based confirmation for destructive moderation actions (delete
// listing, ban user). Usage:
//   const [confirmEl, ask] = useConfirm();
//   if (!(await ask({ title, description, confirmLabel }))) return;
//   ...render {confirmEl} somewhere in the component.
export function useConfirm() {
  const [state, setState] = useState({ open: false, opts: {}, resolve: null });
  const ask = (opts) => new Promise(resolve => setState({ open: true, opts, resolve }));
  const close = (result) => {
    state.resolve?.(result);
    // Keep opts so the text doesn't vanish during the exit animation.
    setState(s => ({ ...s, open: false, resolve: null }));
  };
  const element = (
    <ConfirmModal
      open={state.open}
      variant="destructive"
      title={state.opts.title}
      description={state.opts.description}
      confirmLabel={state.opts.confirmLabel}
      icon={state.opts.icon}
      onCancel={() => close(false)}
      onConfirm={() => close(true)}
    />
  );
  return [element, ask];
}

export const confirmDeleteListing = (title) => ({
  title: A("განცხადების წაშლა?"),
  description: A("\"{title}\" წაიშლება მარკეტფლეისიდან და გამყიდველი მიიღებს შეტყობინებას.", { title }),
  confirmLabel: A("წაშლა"),
});

export const confirmBanUser = (username) => ({
  title: A("მომხმარებლის დაბლოკვა?"),
  description: A("@{username} ვეღარ შეძლებს პლატფორმის გამოყენებას, სანამ არ განბლოკავთ.", { username }),
  confirmLabel: A("დაბლოკვა"),
  icon: Ban,
});

export const STATUS_CONFIG = {
  open:     { label: "მოთხოვნილია",  color: "bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400 dark:border-amber-800" },
  resolved: { label: "მოგვარებულია", color: "bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800" },
  ignored:  { label: "იგნორირებულია", color: "bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700" },
};

export const REASON_LABELS = {
  report_reason_scam:         "თაღლითობა",
  report_reason_fake_listing: "ყალბი განცხადება",
  report_reason_offplatform:  "პლატფორმის გარეთ გარიგება",
  report_reason_harassment:   "შევიწროება",
  report_reason_counterfeit:  "საეჭვო ორიგინალურობა",
  report_reason_other:        "სხვა",
};

// Dates in the admin panel follow the site language: "27 ნოე 2026, 14:05" / "27 Nov 2026, 14:05".
export function formatDate(ts) {
  if (!ts) return "—";
  return formatDayAndTime(ts, adminLang()) || "—";
}

export function Avatar({ username, avatarUrl, size = "h-9 w-9" }) {
  if (avatarUrl) {
    return <img src={avatarUrl} alt={username} className={`${size} rounded-full object-cover`} />;
  }
  return (
    <div className={`${size} rounded-full btn-lavender flex items-center justify-center font-black text-xs shrink-0`}>
      {username?.charAt(0).toUpperCase()}
    </div>
  );
}

export function ActionBtn({ icon, label, color, busy, onClick, testId }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!!busy}
      data-testid={testId}
      className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-[12.5px] font-bold transition-all duration-200 disabled:opacity-50 active:scale-[0.985] ${color}`}
    >
      {busy ? <span className="h-3.5 w-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" /> : icon}
      {label}
    </button>
  );
}

/* ── KPI Card ─────────────────────────────────────────────────────────── */

export function KpiCard({ icon, label, value, gradient, delay = 0 }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay }}
      className="relative overflow-hidden bg-card border border-border rounded-2xl p-6 group hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300"
    >
      <div className={`absolute -top-8 -right-8 h-28 w-28 rounded-full opacity-15 blur-xl ${gradient} transition-opacity duration-300 group-hover:opacity-25`} />
      <div className="flex items-center justify-between mb-4">
        <div className={`h-11 w-11 rounded-2xl flex items-center justify-center ${gradient} shadow-md`}>
          {icon}
        </div>
      </div>
      <p className="text-[12.5px] font-bold text-muted-foreground uppercase tracking-wide mb-1">{label}</p>
      <p className="text-[28px] font-black text-foreground leading-none tabular-nums">{value}</p>
    </motion.div>
  );
}

export function ComingSoon() {
  return (
    <div className="rounded-3xl border border-dashed border-border bg-card/60 px-6 py-12 text-center">
      <Clock size={22} className="mx-auto mb-3 text-muted-foreground" />
      <p className="text-[15px] font-black text-foreground">{A("მალე")}</p>
      <p className="mt-1 text-[12.5px] font-medium text-muted-foreground">
        {A("ეს განყოფილება მალე დაემატება.")}
      </p>
    </div>
  );
}

export function fmtDate(ts) {
  if (!ts) return null;
  return formatDayAndTime(ts, adminLang()) || null;
}
