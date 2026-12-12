import { Home, Compass, PlusCircle, CalendarDays, MessageCircle } from "lucide-react";

// The site's main pages, in the desktop menu's order. The ONE list behind
// both the phone tab bar (BottomNav.jsx, via PHONE_NAV below) and the desktop
// menu (DesktopNav in App.jsx), so the two can't drift apart again (C4:
// Events was missing on phones). Profile is the avatar at the top right on both.
// "nav_messages_short": "შეტყობინებები" is too wide for a phone tab (and
// also means "notifications").
export const MAIN_NAV = [
  { href: "/home",     icon: Home,          labelKey: "home",               testId: "nav-home" },
  { href: "/browse",   icon: Compass,       labelKey: "browse",             testId: "nav-browse" },
  { href: "/sell",     icon: PlusCircle,    labelKey: "sell",               testId: "nav-sell", highlight: true },
  { href: "/events",   icon: CalendarDays,  labelKey: "events_title",       testId: "nav-events" },
  { href: "/messages", icon: MessageCircle, labelKey: "nav_messages_short", testId: "nav-messages", unread: true, alsoActiveOn: ["/chat"] },
];

// The phone tab bar shows the same entries with Messages before Events, next
// to the thumb (owner's choice, 11 Dec 2026, P22). Only the order differs:
// the entries are MAIN_NAV's own objects, so pages, icons and labels can't drift.
const PHONE_ORDER = ["/home", "/browse", "/sell", "/messages", "/events"];
export const PHONE_NAV = PHONE_ORDER.map((href) => MAIN_NAV.find((n) => n.href === href));

// Is this menu entry the page we are on (including its sub-pages)?
// alsoActiveOn: other pages that belong to this entry. An open chat
// (/chat/12) is part of Messages, so Messages stays underlined there (P28).
export const isNavActive = (href, location, alsoActiveOn = []) =>
  [href, ...alsoActiveOn].some((p) => location === p || location.startsWith(p + "/"));
