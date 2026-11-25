// The Sell form remembers an unfinished NEW listing on this device, so
// leaving the page halfway doesn't lose it. One draft per member; it is
// forgotten after 24 hours (uploaded photos nobody uses are cleaned up after
// 48 hours, so a draft never points at a photo that is gone) and as soon as
// the listing is published or "Start over" is tapped. Browser storage can be
// unavailable (private mode, blocked): then the form simply doesn't remember.
const KEY = (userId) => `cosmeo_sell_draft:${userId}`;
export const DRAFT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function loadDraft(userId) {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(KEY(userId));
    if (!raw) return null;
    const draft = JSON.parse(raw);
    if (!draft || typeof draft !== "object" || !draft.startedAt || Date.now() - draft.startedAt > DRAFT_MAX_AGE_MS) {
      localStorage.removeItem(KEY(userId));
      return null;
    }
    return draft;
  } catch {
    return null;
  }
}

export function saveDraft(userId, data) {
  if (!userId) return;
  try {
    const startedAt = loadDraft(userId)?.startedAt || Date.now();
    localStorage.setItem(KEY(userId), JSON.stringify({ ...data, startedAt }));
  } catch {
    /* storage full or blocked: not remembering is fine */
  }
}

export function clearDraft(userId) {
  if (!userId) return;
  try { localStorage.removeItem(KEY(userId)); } catch { /* nothing to do */ }
}
