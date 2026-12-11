// One event as a tappable card: cover photo (or the signature gradient),
// a date badge, name and place. `compact` is the small card of the home strip.
import { Link } from "wouter";
import { MapPin } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatEventDates, dateBadge } from "@/lib/events";

export default function EventCard({ event, compact = false }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language === "en" ? "en" : "ka";
  const badge = dateBadge(event.starts_on, lang);
  const multiDay = Boolean(event.ends_on) && event.ends_on !== event.starts_on;
  return (
    <Link href={`/events/${event.id}`}
      className={`group block overflow-hidden rounded-3xl bg-card card-shadow transition-transform active:scale-[0.985] ${compact ? "w-[240px] shrink-0 snap-start" : ""}`}
      data-testid={`event-card-${event.id}`}>
      <div className={`relative ${compact ? "h-28" : "h-40"} bg-signature`}>
        {event.cover_url && <img src={event.cover_url} alt="" className="absolute inset-0 h-full w-full object-cover" />}
        <div className="absolute left-3 top-3 flex flex-col items-center justify-center rounded-2xl bg-card/95 px-2.5 py-1.5 text-center shadow-sm min-w-[48px]">
          <span className="text-lg font-black leading-none text-foreground">{badge.day}</span>
          <span className="text-[11px] font-bold leading-tight text-primary">{badge.month}</span>
        </div>
        <span className="absolute right-3 top-3 rounded-full bg-card/95 px-2.5 py-1 text-[11px] font-bold text-foreground shadow-sm">
          {t(`event_kind_${event.kind}`)}
        </span>
      </div>
      <div className="p-3.5">
        <h3 className="type-heading text-foreground line-clamp-1">{event.title}</h3>
        {/* The badge already shows the day; repeat the dates only when the
            event runs several days, because the range is new (P19). */}
        {multiDay && (
          <p data-testid="event-card-dates" className="mt-0.5 type-caption text-muted-foreground line-clamp-1">{formatEventDates(event.starts_on, event.ends_on, lang)}</p>
        )}
        <p className="mt-0.5 flex items-center gap-1 type-caption text-muted-foreground">
          <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span className="truncate">{event.place}</span>
        </p>
      </div>
    </Link>
  );
}
