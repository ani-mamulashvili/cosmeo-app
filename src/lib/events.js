// Events (conventions, meetups, photoshoots): dates and labels shared by the
// events pages, the Sell form and the admin dashboard.
//
// Dates are plain "YYYY-MM-DD" strings (Georgia time). Month names are written
// out here so every browser shows the same Georgian text.
const MONTHS = {
  ka: ["იანვარი", "თებერვალი", "მარტი", "აპრილი", "მაისი", "ივნისი", "ივლისი", "აგვისტო", "სექტემბერი", "ოქტომბერი", "ნოემბერი", "დეკემბერი"],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
};

export const EVENT_KINDS = ["convention", "meetup", "photoshoot"];

const parts = (d) => {
  const [y, m, day] = String(d || "").split("-").map(Number);
  return { y, m, day };
};

// "12 დეკემბერი" · "12–14 დეკემბერი" · "30 ნოემბერი – 2 დეკემბერი"
export function formatEventDates(startsOn, endsOn, lang = "ka") {
  const names = MONTHS[lang === "en" ? "en" : "ka"];
  const a = parts(startsOn);
  if (!a.m) return "";
  const one = (p) => `${p.day} ${names[p.m - 1]}`;
  if (!endsOn || endsOn === startsOn) return one(a);
  const b = parts(endsOn);
  if (a.y === b.y && a.m === b.m) return `${a.day}–${b.day} ${names[a.m - 1]}`;
  return `${one(a)} – ${one(b)}`;
}

// Big date badge on cards: { day: "12", month: "დეკ" }.
export function dateBadge(startsOn, lang = "ka") {
  const p = parts(startsOn);
  if (!p.m) return { day: "", month: "" };
  const name = MONTHS[lang === "en" ? "en" : "ka"][p.m - 1];
  return { day: String(p.day), month: lang === "en" ? name : name.slice(0, 3) };
}
