// The item a chat is about, as a marketplace inbox shows it (P24, P25):
// a status chip for the inbox row and the chat, and the strip at the top of
// the chat (photo, title, price, status). The server decides what each person
// may see (GET /api/messages/conversations): for an item that is gone, people
// other than the seller get no photo or price, and the strip is not a link.
import { Link } from "wouter";
import { ChevronRight, Package } from "lucide-react";
import { useTranslation } from "react-i18next";
import Price from "@/components/Price";
import { getThumbUrl } from "@/lib/imageUtils";

// "Sold" or "Unavailable"; nothing for an item that is still for sale.
export function ItemStateChip({ state, testId }) {
  const { t } = useTranslation();
  if (state !== "sold" && state !== "unavailable") return null;
  return (
    <span
      data-testid={testId}
      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${state === "sold" ? "bg-foreground text-background" : "bg-muted text-muted-foreground"}`}
    >
      {state === "sold" ? t("soldLabel") : t("listing_unavailable_short")}
    </span>
  );
}

// The strip under the chat header. The seller of an item that is still for
// sale can mark it sold here; everyone else taps the strip to open the item.
// When the button and the item don't fit side by side (a phone, the long
// Georgian label), the button moves to its own line: the title keeps room.
export function ChatItemStrip({ meta, onMarkSold, marking }) {
  const { t } = useTranslation();
  if (!meta?.listing_id) return null;
  const state = meta.listing_state;
  const canOpen = state !== "unavailable" || meta.i_am_seller;
  const showSell = meta.i_am_seller && state === "available";

  const body = (
    <>
      <div className="h-14 w-14 shrink-0 overflow-hidden rounded-2xl bg-muted">
        {meta.listing_image ? (
          <img data-testid="chat-item-photo" src={getThumbUrl(meta.listing_image)} alt="" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center"><Package className="h-6 w-6 text-muted-foreground/40" aria-hidden="true" /></div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold text-foreground">{meta.listing_title}</p>
        <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          {meta.listing_is_for_sale && meta.listing_price != null && (
            <span className="font-black text-primary"><Price value={meta.listing_price} /></span>
          )}
          {meta.listing_is_for_rent && meta.listing_rent_price != null && (
            <span className="font-bold text-secondary"><Price value={meta.listing_rent_price} /> {t("perDay")}</span>
          )}
          <ItemStateChip state={state} testId="chat-item-state" />
        </div>
      </div>
    </>
  );

  return (
    <div data-testid="chat-item-strip" className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border/40 bg-card/80 px-4 py-2.5 md:rounded-2xl md:border md:px-3">
      {canOpen ? (
        <Link href={`/item/${meta.listing_id}`} className="flex min-w-[12rem] flex-1 items-center gap-3">
          {body}
          {!showSell && <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />}
        </Link>
      ) : (
        <div className="flex min-w-[12rem] flex-1 items-center gap-3 opacity-80">{body}</div>
      )}
      {showSell && (
        <button
          type="button"
          onClick={onMarkSold}
          disabled={marking}
          className="ml-auto h-10 shrink-0 rounded-full border-2 border-primary/40 px-4 text-sm font-bold text-primary transition-colors hover:bg-primary/10 disabled:opacity-60"
        >
          {t("markAsSold")}
        </button>
      )}
    </div>
  );
}
