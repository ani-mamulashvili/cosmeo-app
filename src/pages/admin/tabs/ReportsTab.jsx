// Admin dashboard → Reports: the moderation queue for member reports.

import { useState, useEffect } from "react";
import { Link } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import {
  Package, Flag, CheckCircle2, XCircle, AlertTriangle, Ban, ChevronDown, ChevronUp, ExternalLink, MessageSquare,
} from "lucide-react";
import { api } from "@/lib/api";
import { useToast } from "@/hooks/useToast";
import { useConfirm, confirmBanUser, STATUS_CONFIG, REASON_LABELS, formatDate, Avatar, ActionBtn } from "@/pages/admin/adminUi";
import { ReportConversation } from "@/pages/admin/ReportConversation";

function ReportCard({ report, onUpdate }) {
  const { toast } = useToast();
  const [confirmEl, ask] = useConfirm();
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(null);
  const [chatOpen, setChatOpen] = useState(false);

  async function act(action) {
    if (action === "ban" && !(await ask(confirmBanUser(report.reported_username)))) return;
    setBusy(action);
    try {
      if (action === "resolve") {
        await api.admin.updateReport(report.id, { status: "resolved" });
        toast({ title: "საჩივარი მოგვარებულია" });
        onUpdate(report.id, { status: "resolved" });
      } else if (action === "ignore") {
        await api.admin.updateReport(report.id, { status: "ignored" });
        toast({ title: "საჩივარი იგნორირებულია" });
        onUpdate(report.id, { status: "ignored" });
      } else if (action === "warn") {
        const res = await api.admin.warnUser(report.reported_id);
        toast({ title: `გაფრთხილება გაცემულია — @${res.user.username}-ს ${res.user.warning_count} გაფრთხილება ჰყავს` });
        onUpdate(report.id, { reported_warning_count: res.user.warning_count });
      } else if (action === "ban") {
        await api.admin.banUser(report.reported_id);
        toast({ title: `@${report.reported_username} დაბლოკილია` });
        onUpdate(report.id, { reported_is_banned: true });
      } else if (action === "unban") {
        await api.admin.unbanUser(report.reported_id);
        toast({ title: `@${report.reported_username} განბლოკილია` });
        onUpdate(report.id, { reported_is_banned: false });
      }
    } catch (err) {
      toast({ title: "მოქმედება ჩავარდა", description: err.message, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  }

  const statusCfg = STATUS_CONFIG[report.status] || STATUS_CONFIG.open;
  const reasonLabel = REASON_LABELS[report.reason] || report.reason;
  const isPending = report.status === "open";

  return (
    <div className={`bg-card rounded-2xl border transition-all ${expanded ? "border-primary/40 shadow-md" : "border-border hover:border-primary/30"}`}>
      <button className="w-full text-left p-4 flex items-start gap-3" onClick={() => setExpanded(v => !v)} data-testid={`button-expand-report-${report.id}`}>
        <Avatar username={report.reported_username} avatarUrl={report.reported_avatar} size="h-10 w-10" />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-extrabold text-[14px] text-foreground">@{report.reported_username}</span>
            {report.reported_is_banned && <span className="text-[10px] font-bold bg-red-100 text-red-600 border border-red-200 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800 px-2 py-0.5 rounded-full">დაბლოკილი</span>}
            <span className={`text-[11px] font-bold border px-2 py-0.5 rounded-full ${statusCfg.color}`}>{statusCfg.label}</span>
          </div>
          <p className="text-[12.5px] text-muted-foreground mt-0.5 font-medium">
            <span className="font-bold text-foreground/70">{reasonLabel}</span>
            {report.detail && <> · {report.detail.length > 60 ? report.detail.slice(0, 60) + "…" : report.detail}</>}
          </p>
          <p className="text-[11px] text-muted-foreground mt-1">მიმართა @{report.reporter_username} · {formatDate(report.created_at)}</p>
        </div>
        <div className="shrink-0 text-muted-foreground mt-0.5">{expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}</div>
      </button>

      <AnimatePresence>
        {expanded && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden">
            <div className="px-4 pb-4 border-t border-border pt-3 flex flex-col gap-4">
              {(report.listing_id || report.conversation_id) && (
                <div className="flex gap-2 flex-wrap">
                  {report.listing_id && (
                    <Link href={`/item/${report.listing_id}`}>
                      <span className="flex items-center gap-1.5 text-[12px] font-bold bg-info-soft border border-info text-info-ink hover:bg-info-soft dark:bg-info/20 dark:border-info dark:text-info-ink dark:hover:bg-info/40 px-3 py-1.5 rounded-xl transition-colors cursor-pointer">
                        <Package size={13} />{report.listing_title ? report.listing_title.slice(0, 30) : `განცხადება #${report.listing_id}`}<ExternalLink size={11} />
                      </span>
                    </Link>
                  )}
                  {report.conversation_id && (
                    // The member chat page is only for the two members; admins read it here.
                    <button
                      type="button"
                      onClick={() => setChatOpen(true)}
                      data-testid={`button-report-conversation-${report.id}`}
                      className="flex items-center gap-1.5 text-[12px] font-bold bg-primary/10 border border-primary/20 text-primary px-3 py-1.5 rounded-xl hover:bg-primary/20 transition-colors"
                    >
                      <MessageSquare size={13} />საუბრის ნახვა
                    </button>
                  )}
                  {report.conversation_id && (
                    <ReportConversation reportId={report.id} reportedUserId={report.reported_id} open={chatOpen} onOpenChange={setChatOpen} />
                  )}
                </div>
              )}
              <div className="flex flex-col gap-2">
                {isPending && (
                  <div className="flex gap-2 flex-wrap">
                    <ActionBtn icon={<CheckCircle2 size={14} />} label="დამტკიცება" color="bg-emerald-500 hover:bg-emerald-600 text-white" busy={busy === "resolve"} onClick={() => act("resolve")} testId={`button-resolve-${report.id}`} />
                    {/* This button BANS the reported user — it was previously
                        labelled "Delete" (წაშლა), hiding what it really does. */}
                    {report.reported_id && !report.reported_is_banned && (
                      <ActionBtn icon={<Ban size={14} />} label="დაბლოკვა" color="bg-red-100 hover:bg-red-200 text-red-700 border border-red-300 dark:bg-red-900/30 dark:hover:bg-red-900/50 dark:text-red-400 dark:border-red-800" busy={busy === "ban"} onClick={() => act("ban")} testId={`button-report-ban-${report.id}`} />
                    )}
                    <ActionBtn icon={<AlertTriangle size={14} />} label="გაფრთხილება" color="bg-amber-100 hover:bg-amber-200 text-amber-700 border border-amber-300 dark:bg-amber-900/30 dark:hover:bg-amber-900/50 dark:text-amber-400 dark:border-amber-800" busy={busy === "warn"} onClick={() => act("warn")} testId={`button-report-warn-${report.id}`} />
                    <ActionBtn icon={<XCircle size={14} />} label="იგნორი" color="bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-400" busy={busy === "ignore"} onClick={() => act("ignore")} testId={`button-ignore-${report.id}`} />
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {confirmEl}
    </div>
  );
}

export function ReportsTab() {
  const { toast } = useToast();
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("");

  async function load() {
    setLoading(true);
    try {
      const params = {};
      if (statusFilter) params.status = statusFilter;
      setReports(await api.admin.reports(params));
    } catch (err) {
      toast({ title: "ჩატვირთვა ვერ მოხერხდა", description: err.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional: runs only when the listed values change
  useEffect(() => { load(); }, [statusFilter]);

  function handleUpdate(reportId, patch) {
    setReports(prev => prev.map(r => r.id === reportId ? { ...r, ...patch } : r));
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-2 flex-wrap">
        {[
          { label: "ყველა", value: "" },
          { label: "მოთხოვნილია", value: "open" },
          { label: "მოგვარებული", value: "resolved" },
          { label: "იგნორირებული", value: "ignored" },
        ].map(pill => (
          <button
            key={pill.value}
            onClick={() => setStatusFilter(pill.value)}
            className={`px-3.5 py-1.5 rounded-xl text-[12.5px] font-bold border transition-all duration-200 ${
              statusFilter === pill.value ? "bg-primary text-primary-foreground border-primary shadow-sm" : "bg-card text-muted-foreground border-border hover:border-primary/40"
            }`}
          >
            {pill.label}
          </button>
        ))}
      </div>
      {loading ? (
        <div className="flex flex-col gap-3">{[1, 2, 3].map(i => <div key={i} className="h-20 bg-card rounded-2xl border border-border animate-pulse" />)}</div>
      ) : reports.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <Flag size={36} className="text-muted-foreground/30 mb-3" />
          <p className="text-[14px] font-bold text-muted-foreground">საჩივარი არ მოიძებნა</p>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {reports.map(r => <ReportCard key={r.id} report={r} onUpdate={handleUpdate} />)}
        </div>
      )}
    </div>
  );
}
