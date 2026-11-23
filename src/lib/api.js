import { encodeUploadPair } from "./imageUtils";
import i18n from "@/i18n";
import { translateServerMessage } from "./serverMessages";

// Server messages are English; show them in the visitor's language.
const say = (message) => translateServerMessage(message, i18n.language);

const BASE = import.meta.env.VITE_API_URL || "/api";

function getToken() {
  return localStorage.getItem("kosmeo_token");
}

function authHeaders(extra = {}) {
  const token = getToken();
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}

async function request(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    headers: authHeaders(),
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Some answers carry a machine code plus a readable message (e.g.
    // admin_confirmation_required); show the readable one, keep the code.
    const text = data.message && /^[a-z_]+$/.test(data.error || "") ? data.message : data.error;
    const err = new Error(say(text) || `Request failed: ${res.status}`);
    if (data.error) err.code = data.error;
    // Attach any extra diagnostic fields the backend includes so callers
    // can log them without exposing them to users.
    if (data.detail) err.detail = data.detail;
    throw err;
  }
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
    register: (body) =>
      request("/auth/register", { method: "POST", body: JSON.stringify(body) }),
    checkInvite: (code) => request(`/auth/invite/${encodeURIComponent(code)}`),
    login: (body) =>
      request("/auth/login", { method: "POST", body: JSON.stringify(body) }),
    // The admin gate: issues an 8-hour admin-scoped session, and only to a
    // full admin. Every refusal is the same generic 401.
    adminLogin: (body) =>
      request("/auth/admin/login", { method: "POST", body: JSON.stringify(body) }),
    // Ends the admin session AND every other session of that account.
    adminLogout: () => request("/auth/admin/logout", { method: "POST" }),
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
  },

  listings: {
    list: (params = {}) => {
      const qs = new URLSearchParams(
        Object.entries(params).filter(([, v]) => v != null && v !== "")
      ).toString();
      return request(`/listings${qs ? `?${qs}` : ""}`);
    },
    trending: () => request("/listings/trending"),
    featured: () => request("/listings?limit=80").then(rows => rows.filter(r => r.is_featured)),
    get: (id) => request(`/listings/${id}`),
    create: (body) =>
      request("/listings", { method: "POST", body: JSON.stringify(body) }),
    delete: (id) => request(`/listings/${id}`, { method: "DELETE" }),
    byUser: (userId) => request(`/listings/user/${userId}`),
    me: () => request("/listings/me"),
    markSold: (id) => request(`/listings/${id}/sold`, { method: "PATCH" }),
    markAvailable: (id) => request(`/listings/${id}/available`, { method: "PATCH" }),
    buyers: (id) => request(`/listings/${id}/buyers`),
  },

  users: {
    search: (q) => request(`/auth/search-user?q=${encodeURIComponent(q)}`),
  },

  wallet: {
    balance: () => request("/wallet"),
    withdraw: (body) =>
      request("/wallet/withdraw", { method: "POST", body: JSON.stringify(body) }),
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
    getMessages: (convId) => request(`/messages/conversations/${convId}`),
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
      const res = await fetch(`${BASE}/reports`, {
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
    reportReasons: () => request("/admin/reports/reasons"),
    updateReport: (id, body) =>
      request(`/admin/reports/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    warnUser:    (id) => request(`/admin/users/${id}/warn`,    { method: "POST" }),
    suspendUser: (id) => request(`/admin/users/${id}/suspend`, { method: "POST" }),
    banUser:     (id) => request(`/admin/users/${id}/ban`,     { method: "POST" }),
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
    deleteListing:  (id) => request(`/admin/listings/${id}`, { method: "DELETE" }),
  },

  notifications: {
    list: () => request("/notifications"),
    markRead: (id) => request(`/notifications/${id}/read`, { method: "PUT" }),
    dismiss: (id) => request(`/notifications/${id}`, { method: "DELETE" }),
  },

  upload: {
    avatar: async (file) => {
      const formData = new FormData();
      formData.append("avatar", file);
      const token = getToken();
      const res = await fetch(`${BASE}/auth/avatar`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(say(data.error || "Avatar upload failed"));
      return data;
    },
    // Photos are resized in the browser into a full image + thumbnail pair
    // (encodeUploadPair) before upload; the Worker verifies and stores both.
    single: async (file) => {
      const { full, thumb } = await encodeUploadPair(file);
      const formData = new FormData();
      formData.append("image", full);
      formData.append("thumb", thumb);
      const token = getToken();
      const res = await fetch(`${BASE}/upload`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(say(data.error) || "Upload failed");
      return data;
    },
    multiple: async (files) => {
      const formData = new FormData();
      // One photo at a time keeps peak memory low on phones.
      for (const file of files) {
        const { full, thumb } = await encodeUploadPair(file);
        formData.append("images", full);
        formData.append("thumbs", thumb);
      }
      const token = getToken();
      const res = await fetch(`${BASE}/upload/multiple`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(say(data.error) || "Upload failed");
      return data;
    },
    chatImage: async (file) => {
      const { full, thumb } = await encodeUploadPair(file);
      const formData = new FormData();
      formData.append("image", full);
      formData.append("thumb", thumb);
      const token = getToken();
      const res = await fetch(`${BASE}/upload/chat-image`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(say(data.error) || "Upload failed");
      return data;
    },
  },
};
