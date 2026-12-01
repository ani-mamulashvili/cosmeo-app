// Admin panel text. The admin pages are written in Georgian; A("…") returns the
// English version when the site is in English. Values go in {braces}:
//   A("@{username} დაბლოკილია", { username }) → "@nino is banned"
// AdminDashboard uses useTranslation(), so the whole panel re-renders when the
// language changes. A missing English entry falls back to the Georgian text
// (tests/worker/translations.test.mjs checks every A("…") has one).
import i18n from "@/i18n";

export const ADMIN_EN = {
  // Dashboard
  "მიმოხილვა": "Overview",
  "განცხადებები": "Listings",
  "მომხმარებლები": "Users",
  "რეპორტები": "Reports",
  "ივენთები": "Events",
  "მოლოდინის სია": "Waitlist",
  "მართვის პანელი": "Admin panel",
  "გამარჯობა, ადმინ!": "Hello, admin!",
  "გამოსვლა": "Log out",
  "ქართველი კრეატორები": "Georgian creators",
  "აქტიური განცხადებები": "Active listings",
  "ღია რეპორტები": "Open reports",
  "მალე": "Coming soon",
  "ეს განყოფილება მალე დაემატება.": "This section is coming soon.",

  // Shared
  "განცხადების წაშლა?": "Delete listing?",
  "\"{title}\" წაიშლება მარკეტფლეისიდან და გამყიდველი მიიღებს შეტყობინებას.": "\"{title}\" will be removed from the marketplace and the seller will be notified.",
  "წაშლა": "Delete",
  "მომხმარებლის დაბლოკვა?": "Ban user?",
  "@{username} ვეღარ შეძლებს პლატფორმის გამოყენებას, სანამ არ განბლოკავთ.": "@{username} won't be able to use the platform until you unban them.",
  "დაბლოკვა": "Ban",
  "განბლოკვა": "Unban",
  "მოთხოვნილია": "Open",
  "მოგვარებულია": "Resolved",
  "იგნორირებულია": "Ignored",
  "თაღლითობა": "Scam",
  "ყალბი განცხადება": "Fake listing",
  "პლატფორმის გარეთ გარიგება": "Deal off the platform",
  "შევიწროება": "Harassment",
  "საეჭვო ორიგინალურობა": "Possible counterfeit",
  "სხვა": "Other",
  "ჩატვირთვა ვერ მოხერხდა": "Couldn't load",
  "შეცდომა": "Error",
  "დამტკიცება": "Approve",
  "დამტკიცებულია": "Approved",
  "გაფრთხილება": "Warn",
  "გაფრთხილება გაცემულია — @{username}-ს {count} გაფრთხილება ჰყავს": "Warning sent: @{username} now has {count} warning(s)",
  "განცხადება წაშლილია": "Listing deleted",
  "დაბლოკილი": "Banned",
  "(დაბლოკილი)": "(banned)",
  "ყველა": "All",
  "ახალი": "New",
  "განახლება": "Refresh",

  // Events
  "ფესტივალი": "Convention",
  "შეხვედრა": "Meetup",
  "ფოტოსესია": "Photoshoot",
  "ივენთი შენახულია": "Event saved",
  "ივენთი დაემატა 🎉": "Event added 🎉",
  "ვერ შეინახა": "Couldn't save",
  "ივენთის რედაქტირება": "Edit event",
  "ახალი ივენთი": "New event",
  "დახურვა": "Close",
  "ფოტოს შეცვლა": "Change photo",
  "ფოტოს დამატება": "Add photo",
  "სახელი": "Name",
  "მაგ. Tbilisi Comic Con": "e.g. Tbilisi Comic Con",
  "ტიპი": "Type",
  "დაწყება": "Starts",
  "დასრულება": "Ends",
  "(თუ რამდენიმე დღეა)": "(if it runs several days)",
  "ადგილი": "Place",
  "მაგ. ექსპო ჯორჯია, თბილისი": "e.g. Expo Georgia, Tbilisi",
  "მოკლე აღწერა": "Short description",
  "შენახვა": "Save",
  "ივენთის წაშლა?": "Delete event?",
  "\"{title}\" წაიშლება. მასზე მონიშნული განცხადებები დარჩება, უბრალოდ ივენთის გარეშე.": "\"{title}\" will be deleted. Listings tagged with it stay, just without the event.",
  "ივენთი წაიშალა": "Event deleted",
  "ივენთები ჯერ არ არის": "No events yet",
  "{n} განცხ.": "{n} listings",
  "შეცვლა": "Edit",

  // Listings
  "დამატებულია გამორჩეულებში ✨": "Added to featured ✨",
  "ამოღებულია გამორჩეულებიდან": "Removed from featured",
  "მოლოდინში": "Pending",
  "საეჭვო": "Reported",
  "განცხადება არ მოიძებნა": "No listings found",
  "გამორჩეული": "Featured",
  "დაფლაგირებული": "Flagged",
  "მოხსნა": "Remove",
  "გამორჩევა": "Feature",

  // Quick moderation
  "სასწრაფო მოდერაცია": "Quick moderation",
  "ყველაფერი წმინდაა — მოსანახავი არაფერია": "All clear: nothing to review",

  // Reports
  "რეპორტი მოგვარებულია": "Report resolved",
  "რეპორტი იგნორირებულია": "Report ignored",
  "@{username} დაბლოკილია": "@{username} is banned",
  "@{username} განბლოკილია": "@{username} is unbanned",
  "მოქმედება ჩავარდა": "Action failed",
  "მიმართა @{username}": "Reported by @{username}",
  "განცხადება #{id}": "Listing #{id}",
  "საუბრის ნახვა": "View conversation",
  "საუბრის დამალვა": "Hide conversation",
  "მხოლოდ სანახავად": "Read only",
  "შეტყობინებები არ არის": "No messages",
  "ჩატვირთვა…": "Loading…",
  "იგნორი": "Ignore",
  "მოგვარებული": "Resolved",
  "იგნორირებული": "Ignored",
  "რეპორტი არ მოიძებნა": "No reports found",

  // Users
  "@{username} ვერიფიცირებულია 💗": "@{username} is verified 💗",
  "@{username} ვერიფიკაცია მოხსნილია": "@{username} is no longer verified",
  "@{username} — მოქმედება შესრულებულია": "@{username}: done",
  "მოძებნე მომხმარებელი სახელით ან ემეილით…": "Search users by name or email…",
  "მომხმარებელი არ მოიძებნა": "No users found",
  "{n} განცხადება": "{n} listings",
  "{n} გაფრთხილება": "{n} warnings",
  "ვერიფიკაცია": "Verify",
  "იგივე მოწყობილობა": "Same device",
  "იგივე ინტერნეტი": "Same network",
  "შეიძლება დამთხვევა იყოს": "may be a coincidence",

  // Waitlist
  "გაშვებამდე დარეგისტრირებულები": "Signed up before launch",
  "სულ გამომწერი": "Total sign-ups",
  "ჯერ არავინ დარეგისტრირებულა.": "Nobody has signed up yet.",
  "ელ-ფოსტა": "Email",
  "თარიღი": "Date",
  "მოქმედება": "Action",
  "გაგზავნილია ✓": "Sent ✓",
  "ბმულის გაგზავნა": "Send link",
  "VIP მოწვევა": "VIP invite",
};

export const adminLang = () => (String(i18n.language || "ka").startsWith("en") ? "en" : "ka");

export function A(ka, values) {
  let text = adminLang() === "en" ? (ADMIN_EN[ka] ?? ka) : ka;
  if (values) for (const [k, v] of Object.entries(values)) text = text.split(`{${k}}`).join(String(v ?? ""));
  return text;
}
