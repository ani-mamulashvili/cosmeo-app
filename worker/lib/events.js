// Events (conventions, meetups, photoshoots) — shared by the public
// /api/events routes, the admin routes and the listing form.
import { z } from "zod";

export const EVENT_KINDS = ["convention", "meetup", "photoshoot"];
export const EVENT_NOT_FOUND = "Event not found";
export const EVENT_ENDED = "This event has already ended.";

// Today's date in Georgia (UTC+4 all year), as YYYY-MM-DD.
export const TODAY_SQL = "date('now', '+4 hours')";
// An event still counts as upcoming on its last day.
export const UPCOMING_SQL = `coalesce(e.ends_on, e.starts_on) >= ${TODAY_SQL}`;

export const EVENT_COLUMNS = "e.id, e.title, e.kind, e.starts_on, e.ends_on, e.place, e.description, e.cover_url";

const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date")
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s), "Choose a date");

export const eventSchema = z.object({
  title: z.string().trim().min(2, "Name must be at least 2 characters").max(100, "Name must be 100 characters or fewer"),
  kind: z.enum(EVENT_KINDS).optional().default("convention"),
  starts_on: DATE,
  ends_on: DATE.nullable().optional().or(z.literal("").transform(() => null)),
  place: z.string().trim().min(2, "Add a place").max(150, "Place must be 150 characters or fewer"),
  description: z.string().trim().max(1000, "Description must be 1000 characters or fewer").optional().default(""),
}).refine((d) => !d.ends_on || d.ends_on >= d.starts_on, { message: "The end date can't be before the start date", path: ["ends_on"] });

// The listing form's event tag: the event must exist and not be over — except
// that an edited listing may keep the event it already had.
export async function checkListingEvent(db, eventId, keepId = null) {
  if (eventId == null) return null;
  const e = await db.prepare(`SELECT e.id, ${UPCOMING_SQL} AS upcoming FROM events e WHERE e.id = ?1`).bind(eventId).first();
  if (!e) return EVENT_NOT_FOUND;
  if (!e.upcoming && eventId !== keepId) return EVENT_ENDED;
  return null;
}
