import { encodeUploadPair, prepareImageFile, MAX_LISTING_BYTES } from "./imageUtils";
import i18n from "@/i18n";
import { translateServerMessage } from "./serverMessages";
import { getDeviceId } from "./device";

// Server messages are English; show them in the visitor's language.
const say = (message) => translateServerMessage(message, i18n.language);

const BASE = import.meta.env.VITE_API_URL || "/api";

function getToken() {
  try { return localStorage.getItem("kosmeo_token"); } catch { return null; }
}

function authHeaders(extra = {}) {
  const token = getToken();
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}

// fetch() only rejects when the server can't be reached (offline, dropped
// connection): show a readable message instead of the browser's "Failed to fetch".
async function send(path, options) {
  try {
    return await fetch(`${BASE}${path}`, options);
  } catch {
    throw new Error(i18n.t("networkError"));
  }
}

async function request(path, options = {}) {
  const res = await send(path, {
    headers: authHeaders(),
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Some answers carry a machine code plus a readable message (e.g.
    // admin_confirmation_required); show the readable one, keep the code.
    const text = data.message && /^[a-z_]+$/.test(data.error || "") ? data.message : data.error;
    const err = new Error(say(text) || `Request failed: ${res.status}`);
    // HTTP status: lets callers tell "signed out" (401) from a passing
    // network or server problem (which must not sign anyone out).
    err.status = res.status;
    // The whole answer, for pages that show extra details (e.g. why an
    // account is suspended and until when).
    err.data = data;
    if (data.error) err.code = data.error;
    // Attach any extra diagnostic fields the backend includes so callers
    // can log them without exposing them to users.
    if (data.detail) err.detail = data.detail;
    throw err;
  }
  return data;
}

// Multipart upload (photos). Throws an Error with a translated message.
async function postForm(path, formData, fallback = "Upload failed") {
  const token = getToken();
  const res = await send(path, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: formData,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(say(data.error || fallback));
  return data;
}

export const api = {
  waitlist: {
    // Returns { ok, duplicate, error } — does NOT throw so the caller can
    // distinguish a 409 duplicate from a real server error without the
    // request() helper swallowing the structured payload.
    join: async (email) => {
      const res = await fetch(`${BASE}/waitlist`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => ({}));
      return { ok: res.ok, status: res.status, ...data };
    },
  },
  auth: {
    // Sign-up and login also send this browser's device code (src/lib/device.js).
    register: (body) =>
      request("/auth/register", { method: "POST", body: JSON.stringify({ ...body, deviceId: getDeviceId() }) }),
    checkInvite: (code) => request(`/auth/invite/${encodeURIComponent(code)}`),
    login: (body) =>
      request("/auth/login", { method: "POST", body: JSON.stringify({ ...body, deviceId: getDeviceId() }) }),
    // The admin gate: issues an 8-hour admin-scoped session, and only to a
    // full admin. Every refusal is the same generic 401.
    adminLogin: (body) =>
      request("/auth/admin/login", { method: "POST", body: JSON.stringify(body) }),
    // Ends the admin session AND every other session of that account.
    adminLogout: () => request("/auth/admin/logout", { method: "POST" }),
    // Ends this login on the server (other devices stay logged in).
    logout: () => request("/auth/logout", { method: "POST" }),
    // "Log out on all devices": ends every login of the account.
    logoutAll: () => request("/auth/logout-all", { method: "POST" }),
    me: () => request("/auth/me"),
    updateMe: (body) =>
      request("/auth/me", { method: "PATCH", body: JSON.stringify(body) }),
    resendVerification: () =>
      request("/auth/resend-verification", { method: "POST" }),
    verifyEmail: (token) =>
      request("/auth/verify-email", { method: "POST", body: JSON.stringify({ token }) }),
    forgotPassword: (email) =>
      request("/auth/forgot-password", { method: "POST", body: JSON.stringify({ email }) }),
    resetPassword: (token, password) =>
      request("/auth/reset-password", { method: "POST", body: JSON.stringify({ token, password }) }),
    validateResetToken: (token) =>
      request("/auth/validate-reset-token", { method: "POST", body: JSON.stringify({ token }) }),
    deleteAccount: (body) =>
      request("/auth/delete-account", { method: "POST", body: JSON.stringify(body) }),
    // → { user, token } (every other device is signed out).
    changePassword: (currentPassword, newPassword) =>
      request("/auth/change-password", { method: "POST", body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }) }),
  },

  listings: {
    list: (params = {}) => {
      const qs = new URLSearchParams(
        Object.entries(params).filter(([, v]) => v != null && v !== "")
      ).toString();
      return request(`/listings${qs ? `?${qs}` : ""}`);
    },
    get: (id) => request(`/listings/${id}`),
    create: (body) =>
      request("/listings", { method: "POST", body: JSON.stringify(body) }),
    update: (id, body) =>
      request(`/listings/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    delete: (id) => request(`/listings/${id}`, { method: "DELETE" }),
    byUser: (userId) => request(`/listings/user/${userId}`),
    me: () => request("/listings/me"),
    markSold: (id) => request(`/listings/${id}/sold`, { method: "PATCH" }),
    markAvailable: (id) => request(`/listings/${id}/available`, { method: "PATCH" }),
    buyers: (id) => request(`/listings/${id}/buyers`),
  },

  // Conventions, meetups and photoshoots. Listings of an event come from
  // listings.list({ event: id }).
  events: {
    list: () => request("/events"),
    get: (id) => request(`/events/${id}`),
  },

  users: {
    search: (q) => request(`/auth/search-user?q=${encodeURIComponent(q)}`),
    profile: (username) => request(`/users/${encodeURIComponent(username)}`),
  },

  // Paid extras (Bank of Georgia). start → { payment_id, redirect_url }.
  payments: {
    start: (product, listingId, lang) =>
      request("/payments/start", { method: "POST", body: JSON.stringify({ product, listing_id: listingId, lang }) }),
    get: (id) => request(`/payments/${id}`),
  },

  reviews: {
    forSeller: (userId) => request(`/reviews/${userId}`),
    forBuyer: (userId) => request(`/reviews/buyer/${userId}`),
    submit: (body) =>
      request("/reviews", { method: "POST", body: JSON.stringify(body) }),
  },

  favorites: {
    list: () => request("/favorites"),
    add: (listing_id) =>
      request("/favorites", { method: "POST", body: JSON.stringify({ listing_id }) }),
    remove: (listingId) =>
      request(`/favorites/${listingId}`, { method: "DELETE" }),
  },

  messages: {
    conversations: () => request("/messages/conversations"),
    // after: only messages newer than this message id (the open chat polls with it).
    getMessages: (convId, after) =>
      request(`/messages/conversations/${convId}${after ? `?after=${encodeURIComponent(after)}` : ""}`),
    // { unread } — the number on the Messages tab.
    unreadCount: () => request("/messages/unread-count"),
    startConversation: (listing_id, body, image) =>
      request("/messages/conversations", {
        method: "POST",
        body: JSON.stringify({
          listing_id,
          body,
          ...(image ? { image_url: image.url, thumb_url: image.thumbUrl } : {}),
        }),
      }),
    sendMessage: (convId, body, image) =>
      request(`/messages/conversations/${convId}`, {
        method: "POST",
        body: JSON.stringify({
          body,
          ...(image ? { image_url: image.url, thumb_url: image.thumbUrl } : {}),
        }),
      }),
  },

  reports: {
    create: async ({ reported_user_id, listing_id, conversation_id, reason, detail }) => {
      const token = getToken();
      const res = await send("/reports", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ reported_user_id, listing_id, conversation_id, reason, detail }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(say(err.error) || "Failed to submit report");
      }
      return res.json();
    },
  },

  admin: {
    waitlist: () => request("/admin/waitlist"),
    sendWaitlistLink:      (id) => request(`/admin/waitlist/${id}/send-link`,       { method: "POST" }),
    sendWaitlistVipInvite: (id) => request(`/admin/waitlist/${id}/send-vip-invite`, { method: "POST" }),
    stats: () => request("/admin/stats"),
    reports: (params = {}) => {
      const qs = new URLSearchParams(
        Object.entries(params).filter(([, v]) => v != null && v !== "")
      ).toString();
      return request(`/admin/reports${qs ? `?${qs}` : ""}`);
    },
    updateReport: (id, body) =>
      request(`/admin/reports/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    // Read-only messages of the conversation a report is about (logged).
    reportConversation: (id) => request(`/admin/reports/${id}/conversation`),
    warnUser:    (id) => request(`/admin/users/${id}/warn`,    { method: "POST" }),
    // { reason?, days? } — the member is told the reason when signing in.
    suspendUser: (id, body = {}) => request(`/admin/users/${id}/suspend`, { method: "POST", body: JSON.stringify(body) }),
    banUser:     (id, body = {}) => request(`/admin/users/${id}/ban`,     { method: "POST", body: JSON.stringify(body) }),
    grantAccess: (id) => request(`/admin/users/${id}/grant-access`, { method: "POST" }),
    invites: {
      list: () => request("/admin/invites"),
      // { max_uses?, expires_days?, note? } → the new code
      create: (body) => request("/admin/invites", { method: "POST", body: JSON.stringify(body) }),
      deactivate: (id) => request(`/admin/invites/${id}/deactivate`, { method: "POST" }),
    },
    unbanUser:   (id) => request(`/admin/users/${id}/unban`,   { method: "POST" }),
    verifyUser:  (id) => request(`/admin/users/${id}/verify`,  { method: "POST" }),
    users: (params = {}) => {
      const qs = new URLSearchParams(
        Object.entries(params).filter(([, v]) => v != null && v !== "")
      ).toString();
      return request(`/admin/users${qs ? `?${qs}` : ""}`);
    },
    listings: (params = {}) => {
      const qs = new URLSearchParams(
        Object.entries(params).filter(([, v]) => v != null && v !== "")
      ).toString();
      return request(`/admin/listings${qs ? `?${qs}` : ""}`);
    },
    featureListing: (id) => request(`/admin/listings/${id}/feature`, { method: "POST" }),
    approveListing: (id) => request(`/admin/listings/${id}/approve`, { method: "POST" }),
    // reason: scam | prohibited | photos | duplicate | other (told to the seller).
    hideListing:    (id, reason) => request(`/admin/listings/${id}/hide`, { method: "POST", body: JSON.stringify({ reason }) }),
    deleteListing:  (id, reason) => request(`/admin/listings/${id}`, { method: "DELETE", body: JSON.stringify({ reason }) }),
    events: {
      list: () => request("/admin/events"),
      create: (body) => request("/admin/events", { method: "POST", body: JSON.stringify(body) }),
      update: (id, body) => request(`/admin/events/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
      remove: (id) => request(`/admin/events/${id}`, { method: "DELETE" }),
      // `file` comes from encodeCover. → { cover_url }
      cover: (id, file) => {
        const formData = new FormData();
        formData.append("cover", file);
        return postForm(`/admin/events/${id}/cover`, formData, "Cover upload failed");
      },
    },
  },

  // Blocking: members you blocked can't message you (nor you them), and you
  // don't see their listings. They are not told.
  follows: {
    list: () => request("/follows"),
    follow: (userId) => request(`/follows/${userId}`, { method: "POST" }),
    unfollow: (userId) => request(`/follows/${userId}`, { method: "DELETE" }),
  },

  blocks: {
    list: () => request("/blocks"),
    block: (userId) => request(`/blocks/${userId}`, { method: "POST" }),
    unblock: (userId) => request(`/blocks/${userId}`, { method: "DELETE" }),
  },

  notifications: {
    list: () => request("/notifications"),
    markRead: (id) => request(`/notifications/${id}/read`, { method: "PUT" }),
    markAllRead: () => request("/notifications/read-all", { method: "PUT" }),
    dismiss: (id) => request(`/notifications/${id}`, { method: "DELETE" }),
  },

  upload: {
    // `file` comes from encodeAvatar (max 512 px WebP/JPEG); the Worker
    // checks the bytes and replaces the previous avatar.
    avatar: async (file) => {
      const formData = new FormData();
      formData.append("avatar", file);
      return postForm("/auth/avatar", formData, "Avatar upload failed");
    },
    // `file` comes from encodeCover (max 1500×900). → { cover_url }
    cover: async (file) => {
      const formData = new FormData();
      formData.append("cover", file);
      return postForm("/auth/cover", formData, "Cover upload failed");
    },
    removeCover: () => request("/auth/cover", { method: "DELETE" }),
    // Listing photos. Each one is checked and resized on its own (one photo
    // at a time keeps memory low on phones), so a photo that can't be read
    // doesn't stop the others. Returns one entry per file, in order:
    //   { url, thumbUrl }  or  { error }  (a message safe to show).
    // Throws only when the upload request itself fails.
    listingPhotos: async (files) => {
      const items = new Array(files.length);
      const formData = new FormData();
      const sent = [];
      for (let i = 0; i < files.length; i++) {
        try {
          const prepared = await prepareImageFile(files[i], { maxBytes: MAX_LISTING_BYTES });
          const { full, thumb } = await encodeUploadPair(prepared);
          formData.append("images", full);
          formData.append("thumbs", thumb);
          sent.push(i);
        } catch (err) {
          items[i] = { error: err.message || i18n.t("img_process_failed") };
        }
      }
      if (sent.length) {
        const { urls, thumbUrls = [] } = await postForm("/upload/multiple", formData);
        sent.forEach((fileIndex, k) => { items[fileIndex] = { url: urls[k], thumbUrl: thumbUrls[k] }; });
      }
      return items;
    },
    // One chat photo: resized into a full image + thumbnail pair.
    chatImage: async (file) => {
      const { full, thumb } = await encodeUploadPair(file);
      const formData = new FormData();
      formData.append("image", full);
      formData.append("thumb", thumb);
      return postForm("/upload/chat-image", formData);
    },
  },
};
