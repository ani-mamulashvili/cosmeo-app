// /events/:id — one event: cover, date, place, description, and the rentals
// and items members tagged "for this event".
import { useEffect, useState } from "react";
import { useParams, useLocation, Link } from "wouter";
import { useTranslation } from "react-i18next";
import { ChevronLeft, MapPin, CalendarDays, Plus } from "lucide-react";
import { api } from "@/lib/api";
import { usePageTitle } from "@/hooks/usePageTitle";
import { formatEventDates } from "@/lib/events";
import LanguageSwitcher from "@/components/LanguageSwitcher";
import ListingCard from "@/components/ListingCard";

function Section({ title, items, note }) {
  if (!items.length) return null;
  return (
    <section className="mt-7">
      <h2 className="type-heading text-foreground mb-3 px-1">{title} <span className="text-muted-foreground">({items.length})</span></h2>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
        {items.map((l, i) => <ListingCard key={l.id} listing={l} index={i} note={note} />)}
      </div>
    </section>
  );
}

export default function EventDetail() {
  const { id } = useParams();
  const { t, i18n } = useTranslation();
  const [, setLocation] = useLocation();
  const [event, setEvent] = useState(null);
  const [state, setState] = useState("loading");
  const [listings, setListings] = useState([]);
  usePageTitle(state === "missing" ? t("event_not_found_title") : event ? event.title : null);

  useEffect(() => {
    let alive = true;
    setState("loading");
    Promise.all([api.events.get(id), api.listings.list({ event: id, limit: 100 })])
      .then(([e, ls]) => { if (alive) { setEvent(e); setListings(ls || []); setState("ready"); } })
      .catch(() => { if (alive) setState("missing"); });
    return () => { alive = false; };
  }, [id]);

  const goBack = () => (window.history.length > 1 ? window.history.back() : setLocation("/events"));
  const lang = i18n.language === "en" ? "en" : "ka";
  const dates = event ? formatEventDates(event.starts_on, event.ends_on, lang) : "";
  const rentals = listings.filter((l) => l.is_for_rent);
  const forSale = listings.filter((l) => !l.is_for_rent);

  return (
    <div className="flex flex-col min-h-full bg-background">
      <div className="sticky top-0 z-30 bg-card/95 backdrop-blur-xl pt-12 md:pt-6 pb-3 px-4 border-b border-border/20">
        <div className="flex items-center gap-2 md:max-w-3xl md:mx-auto">
          <button onClick={goBack} aria-label={t("wl_back")}
            className="h-10 w-10 rounded-full bg-muted flex items-center justify-center shrink-0 hover:bg-muted/70 transition-colors">
            <ChevronLeft className="h-5 w-5 text-foreground" />
          </button>
          <p className="flex-1 min-w-0 truncate type-heading text-foreground">{t("events_title")}</p>
          <span className="md:hidden"><LanguageSwitcher /></span>
        </div>
      </div>

      {state === "loading" && (
        <div className="flex flex-1 items-center justify-center py-24">
          <span className="h-6 w-6 rounded-full border-2 border-primary/30 border-t-primary animate-spin" />
        </div>
      )}
      {state === "missing" && (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center" data-testid="event-missing">
          <p className="type-body text-muted-foreground">{t("event_not_found")}</p>
          <Link href="/events" className="rounded-2xl bg-primary/10 px-5 py-2.5 type-body font-bold text-primary">{t("events_all")}</Link>
        </div>
      )}
      {state === "ready" && (
        <div className="flex-1 p-4 pb-28 md:max-w-3xl md:mx-auto md:w-full" data-testid="event-detail">
          <div className="relative h-48 sm:h-60 overflow-hidden rounded-3xl bg-signature">
            {event.cover_url && <img src={event.cover_url} alt="" className="absolute inset-0 h-full w-full object-cover" />}
          </div>
          <div className="mt-4 px-1">
            <span className="inline-block rounded-full bg-blush-soft px-2.5 py-1 type-caption font-bold text-blush-ink">{t(`event_kind_${event.kind}`)}</span>
            <h1 className="type-display text-foreground mt-2">{event.title}</h1>
            <p className="mt-2 flex items-center gap-1.5 type-body font-bold text-foreground">
              <CalendarDays className="h-4 w-4 text-primary shrink-0" aria-hidden="true" /> {dates}
              {!event.upcoming && <span className="text-muted-foreground font-semibold">· {t("event_past")}</span>}
            </p>
            <p className="mt-1 flex items-center gap-1.5 type-body text-muted-foreground">
              <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" /> {event.place}
            </p>
            {event.description && <p className="mt-3 type-body text-foreground/90 whitespace-pre-line">{event.description}</p>}
            {event.upcoming && (
              <Link href={`/sell?event=${event.id}`}
                className="mt-5 flex w-full items-center justify-center gap-1.5 min-h-12 px-5 py-2 rounded-2xl btn-signature type-body font-black text-center"
                data-testid="event-add-listing">
                <Plus className="h-4 w-4" /> {t("event_add_listing")}
              </Link>
            )}
          </div>

          <Section title={t("event_rentals")} items={rentals} note={t("event_available_for", { date: dates })} />
          <Section title={t("event_for_sale")} items={forSale} />
          {listings.length === 0 && (
            <p className="mt-8 rounded-2xl bg-muted/60 p-5 text-center type-body text-muted-foreground" data-testid="event-no-listings">
              {t("event_no_listings")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
