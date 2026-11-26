// Admin → Reports: read-only view of the chat a report points at. Opening it
// is written to the admin action log on the server
// (GET /api/admin/reports/:id/conversation). Admin screens are Georgian only.
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { api } from "@/lib/api";

export function ReportConversation({ reportId, reportedUserId, open, onOpenChange }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setData(null);
    setError(null);
    api.admin.reportConversation(reportId)
      .then((d) => { if (!cancelled) setData(d); })
      .catch((err) => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, [open, reportId]);

  const conv = data?.conversation;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[85dvh] flex flex-col">
        <DialogHeader>
          <DialogTitle>საუბარი საჩივრისთვის #{reportId}</DialogTitle>
          <DialogDescription>
            {conv
              ? `@${conv.buyer_username || "?"} ↔ @${conv.seller_username || "?"}${conv.listing_title ? ` · „${conv.listing_title}“` : ""}`
              : "მხოლოდ წასაკითხად. ნახვა ადმინის ჟურნალში იწერება."}
          </DialogDescription>
        </DialogHeader>
        <div className="flex-1 overflow-y-auto flex flex-col gap-2 pr-1" data-testid="admin-report-conversation">
          {error && <p className="text-sm font-bold text-error">{error}</p>}
          {!error && !data && <p className="text-sm text-muted-foreground">იტვირთება…</p>}
          {data && data.messages.length === 0 && <p className="text-sm text-muted-foreground">შეტყობინებები არ არის.</p>}
          {data?.messages.map((m) => {
            const reported = reportedUserId && m.sender_id === reportedUserId;
            return (
              <div key={m.id} className={`rounded-2xl px-3 py-2 text-sm ${reported ? "bg-blush-soft border border-blush" : "bg-muted"}`}>
                <p className="text-[12px] font-bold text-muted-foreground">
                  @{m.sender_username || "?"}{reported ? " (გასაჩივრებული)" : ""} · {new Date(m.created_at).toLocaleString("ka-GE")}
                </p>
                {m.body && <p className="whitespace-pre-wrap break-words text-foreground">{m.body}</p>}
                {m.attachments?.map((a) => (
                  <a key={a.url} href={a.url} target="_blank" rel="noreferrer" className="mt-1 block">
                    <img src={a.thumbUrl || a.url} alt="ჩატის ფოტო" className="max-h-40 rounded-xl" loading="lazy" />
                  </a>
                ))}
              </div>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
