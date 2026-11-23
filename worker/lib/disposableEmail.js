// Disposable/temporary-email blocking — same list and behaviour as the old
// server (server/disposableEmail.js). The domain list is shared with the old
// server until it is removed; add new domains only in that JSON file.
import list from "../../server/config/disposableEmailDomains.json" with { type: "json" };

const DISPOSABLE_EMAIL_DOMAINS = new Set(list.domains);

export function extractEmailDomain(email) {
  if (typeof email !== "string") return null;
  const normalized = email.trim().toLowerCase();
  const atIndex = normalized.lastIndexOf("@");
  if (atIndex === -1 || atIndex === normalized.length - 1) return null;
  return normalized.slice(atIndex + 1);
}

export function isDisposableEmail(email) {
  const domain = extractEmailDomain(email);
  if (!domain) return false;
  return DISPOSABLE_EMAIL_DOMAINS.has(domain);
}

export const DISPOSABLE_EMAIL_ERROR = "Please use a permanent email address.";
