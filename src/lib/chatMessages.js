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
