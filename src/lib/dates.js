// Dates and times shown on the site, in the site's language (not the phone's).
//
// Month and weekday names are written out here instead of using the browser's
// Georgian date support: some browsers (in-app browsers such as Instagram or
// Facebook, older Android WebViews) don't have it and fall back to English.
// Times are 24-hour, as usual in Georgia.
const MONTHS = {
  ka: ["იანვარი", "თებერვალი", "მარტი", "აპრილი", "მაისი", "ივნისი", "ივლისი", "აგვისტო", "სექტემბერი", "ოქტომბერი", "ნოემბერი", "დეკემბერი"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
};
// Sunday first, like Date.getDay().
const WEEKDAYS_SHORT = {
  ka: ["კვ", "ორშ", "სამ", "ოთხ", "ხუთ", "პარ", "შაბ"],
  en: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
};

const langOf = (lang) => (String(lang || "").startsWith("en") ? "en" : "ka");
const toDate = (ts) => {
  if (ts == null || ts === "") return null;
  const d = ts instanceof Date ? ts : new Date(ts);
  return Number.isNaN(d.getTime()) ? null : d;
};
const monthName = (d, lang, short) => {
  const name = MONTHS[lang][d.getMonth()];
  return short ? name.slice(0, 3) : name;
};
const pad = (n) => String(n).padStart(2, "0");

// "27 ნოე 2026" / "27 Nov 2026"; { year: false } → "27 ნოე"; { long: true } → "27 ნოემბერი 2026".
export function formatDay(ts, lang, { year = true, long = false } = {}) {
  const d = toDate(ts);
  if (!d) return "";
  const l = langOf(lang);
  return `${d.getDate()} ${monthName(d, l, !long)}${year ? ` ${d.getFullYear()}` : ""}`;
}

// "ნოემბერი 2026" / "November 2026" (member since…).
export function formatMonthYear(ts, lang) {
  const d = toDate(ts);
  if (!d) return "";
  return `${monthName(d, langOf(lang), false)} ${d.getFullYear()}`;
}

// "14:05"
export function formatClock(ts) {
  const d = toDate(ts);
  return d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : "";
}

// Chat day divider: "პარ, 27 ნოე" / "Fri, 27 Nov".
export function formatChatDay(ts, lang) {
  const d = toDate(ts);
  if (!d) return "";
  const l = langOf(lang);
  return `${WEEKDAYS_SHORT[l][d.getDay()]}, ${formatDay(d, l, { year: false })}`;
}

// Inbox list: the time for today's messages, otherwise the day.
export function formatInboxTime(ts, lang) {
  const d = toDate(ts);
  if (!d) return "";
  return d.toDateString() === new Date().toDateString() ? formatClock(d) : formatDay(d, lang, { year: false });
}

// "27 ნოე 2026, 14:05" (admin dashboard).
export function formatDayAndTime(ts, lang) {
  const d = toDate(ts);
  return d ? `${formatDay(d, lang)}, ${formatClock(d)}` : "";
}

// Short "how long ago" for notifications, using the site's texts.
export function formatAgo(ts, t) {
  const d = toDate(ts);
  if (!d) return "";
  const mins = Math.floor((Date.now() - d.getTime()) / 60000);
  if (mins < 1) return t("time_now");
  if (mins < 60) return t("time_minutes", { n: mins });
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return t("time_hours", { n: hrs });
  return t("time_days", { n: Math.floor(hrs / 24) });
}
