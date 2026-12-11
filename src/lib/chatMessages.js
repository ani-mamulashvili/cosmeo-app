// Small chat helpers shared by the chat page and the item page's quick chat.
// Pure functions (no imports), tested in tests/worker/site-sweep.test.mjs.

// The buyer's existing conversation about this listing, or null. In the inbox
// list, other_user_id is the other person: the seller when I am the buyer.
export function findBuyerConversation(conversations, listing) {
  if (!Array.isArray(conversations) || !listing) return null;
  return conversations.find((c) =>
    Number(c.listing_id) === Number(listing.id) && Number(c.other_user_id) === Number(listing.seller_id)
  ) || null;
}

// Adds messages that are not shown yet (by id). A sent message can also
// arrive through the regular refresh, so it must never be shown twice.
// Returns the same array when nothing is new.
export function appendNewMessages(list, incoming) {
  if (!Array.isArray(incoming) || incoming.length === 0) return list;
  const seen = new Set(list.map((m) => m.id));
  const added = [];
  for (const m of incoming) {
    if (m && !seen.has(m.id)) { seen.add(m.id); added.push(m); }
  }
  return added.length ? [...list, ...added] : list;
}

// Where the open chat's regular refresh starts (P26). Normally after the
// newest message shown; while one of MY messages is still unread, from just
// before the oldest of them, so the answer brings its new read state and
// "Sent" can turn into "Read". Uses the existing ?after= request.
export function refreshAfterId(list, myId) {
  let last = 0, oldestUnreadMine = Infinity;
  for (const m of list || []) {
    const id = Number(m.id) || 0;
    last = Math.max(last, id);
    if (m.sender_id === myId && !m.is_read) oldestUnreadMine = Math.min(oldestUnreadMine, id);
  }
  return oldestUnreadMine === Infinity ? last : Math.min(last, oldestUnreadMine - 1);
}

// Adds new messages (never twice, like appendNewMessages) and takes the
// read state of messages already shown from the fresh answer (P26).
// Returns the same array when nothing changed.
export function mergeMessages(list, incoming) {
  if (!Array.isArray(incoming) || incoming.length === 0) return list;
  const fresh = new Map(incoming.filter(Boolean).map((m) => [m.id, m]));
  let changed = false;
  const updated = list.map((m) => {
    const f = fresh.get(m.id);
    if (f && Boolean(f.is_read) !== Boolean(m.is_read)) { changed = true; return { ...m, is_read: f.is_read }; }
    return m;
  });
  const withNew = appendNewMessages(updated, incoming);
  return changed || withNew !== updated ? withNew : list;
}
