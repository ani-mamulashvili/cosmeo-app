// /events — upcoming Georgian conventions, meetups and photoshoots.
import { useEffect, useState } from "react";
import { CalendarDays } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import { usePageTitle } from "@/hooks/usePageTitle";
import HeaderControls from "@/components/HeaderControls";
import EventCard from "@/components/EventCard";

export default function Events() {
  const { t } = useTranslation();
  const [events, setEvents] = useState(null);
  usePageTitle(t("events_title"));

  useEffect(() => {
    api.events.list().then(setEvents).catch(() => setEvents([]));
  }, []);

  return (
    <div className="flex flex-col min-h-full bg-background">
      <div className="page-header" data-page-header>
        <div className="flex items-center justify-between gap-2 page-col-wide">
          <h1 className="type-title text-foreground min-w-0 truncate">{t("events_title")}</h1>
          <HeaderControls />
        </div>
      </div>

      <div className="flex-1 p-4 pt-5 pb-28 page-col-wide">
        <p className="type-body text-muted-foreground mb-5 px-1">{t("events_intro")}</p>
        {events === null ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2].map((i) => <div key={i} className="h-60 rounded-3xl bg-muted animate-pulse" />)}
          </div>
        ) : events.length === 0 ? (
          <div className="flex flex-col items-center py-20 text-center" data-testid="events-empty">
            <div className="h-16 w-16 rounded-full bg-signature-soft flex items-center justify-center mb-4">
              <CalendarDays className="h-7 w-7 text-primary" />
            </div>
            <p className="type-heading text-foreground">{t("events_empty")}</p>
            <p className="type-body text-muted-foreground mt-1 max-w-[280px]">{t("events_empty_hint")}</p>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="events-list">
            {events.map((e) => <EventCard key={e.id} event={e} />)}
          </div>
        )}
      </div>
    </div>
  );
}
