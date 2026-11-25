// Tell a member's followers about a new live listing (in-app notification
// with a link to it). Followers in a block with the seller (either way) are
// skipped; deleted or banned followers too. Never blocks the listing itself.
export async function notifyFollowers(env, sellerId, listingId) {
  try {
    const seller = await env.DB.prepare("SELECT username FROM users WHERE id = ?1").bind(sellerId).first();
    const listing = await env.DB.prepare("SELECT title FROM listings WHERE id = ?1").bind(listingId).first();
    if (!seller || !listing) return 0;
    const title = String(listing.title || "").slice(0, 80);
    const res = await env.DB.prepare(
      `INSERT INTO notifications (user_id, type, message_en, message_ka, link)
       SELECT f.follower_id, 'new_listing', ?3, ?4, ?5
       FROM follows f JOIN users u ON u.id = f.follower_id
       WHERE f.followed_id = ?1 AND u.deleted_at IS NULL AND u.is_banned = 0
         AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = f.follower_id AND b.blocked_id = ?1)
                                                  OR (b.blocker_id = ?1 AND b.blocked_id = f.follower_id))
         AND ?2 > 0`
    ).bind(sellerId, listingId,
      `@${seller.username} listed: ${title}`,
      `@${seller.username}-მა დაამატა: ${title}`,
      `/item/${listingId}`).run();
    return res.meta?.changes ?? 0;
  } catch (err) {
    console.error("[follows] notify failed:", String(err?.message || err));
    return 0;
  }
}
