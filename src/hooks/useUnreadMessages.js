import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { api } from "@/lib/api";
import { hasFullAccess } from "@/lib/access";

// The number of unread chat messages, for the "Messages" link in the phone
// tab bar AND the desktop menu (C5: computers used to show no count).
// App.jsx calls this once and hands the number to both, so there is one
// check, not two. It refreshes once a minute, only while this tab is visible:
// every check is a request to the server, so idle open tabs must not keep asking.
const POLL_INTERVAL = 60_000;

export function useUnreadMessages() {
  const { user, waitlistEnabled } = useAuth();
  const [location] = useLocation();
  const [unread, setUnread] = useState(0);
  // Only members who can use the site: someone still on the waitlist has no
  // chats (the server would refuse), and sees no menu anyway.
  const userId = hasFullAccess(user, waitlistEnabled) ? user.id : null;

  useEffect(() => {
    if (!userId) { setUnread(0); return undefined; }
    async function fetchUnread() {
      if (document.visibilityState !== "visible") return;
      try {
        const { unread: n } = await api.messages.unreadCount();
        setUnread(Number(n) || 0);
      } catch {
        // Ignored: the count just doesn't update this time.
      }
    }
    fetchUnread();
    const timer = setInterval(fetchUnread, POLL_INTERVAL);
    const onVisible = () => { if (document.visibilityState === "visible") fetchUnread(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, [userId]);

  // Opening the inbox clears the count.
  useEffect(() => {
    if (location === "/messages") setUnread(0);
  }, [location]);

  return unread;
}
