import { Home, Compass, PlusCircle, CalendarDays, MessageCircle } from "lucide-react";

// The site's main pages, in order. The ONE list behind both the phone tab
// bar (BottomNav.jsx) and the desktop menu (DesktopNav in App.jsx), so the
// two can't drift apart again (C4: Events was missing on phones and the
// order differed). Profile is the avatar at the top right on both.
// "nav_messages_short": "შეტყობინებები" is too wide for a phone tab (and
// also means "notifications").
export const MAIN_NAV = [
  { href: "/home",     icon: Home,          labelKey: "home",               testId: "nav-home" },
  { href: "/browse",   icon: Compass,       labelKey: "browse",             testId: "nav-browse" },
  { href: "/sell",     icon: PlusCircle,    labelKey: "sell",               testId: "nav-sell", highlight: true },
  { href: "/events",   icon: CalendarDays,  labelKey: "events_title",       testId: "nav-events" },
  { href: "/messages", icon: MessageCircle, labelKey: "nav_messages_short", testId: "nav-messages", unread: true },
];

// Is this menu entry the page we are on (including its sub-pages)?
export const isNavActive = (href, location) => location === href || location.startsWith(href + "/");
