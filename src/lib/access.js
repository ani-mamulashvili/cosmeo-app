// Who may use the marketplace pages (everything except the waitlist landing
// page): either the invite-only gate has been lifted globally
// (PUBLIC_LAUNCH=true → waitlistEnabled=false), or the signed-in user is
// VIP/ADMIN. A plain WAITLIST account (default for every normal signup) does
// not have full access, even while logged in.
export function hasFullAccess(user, waitlistEnabled) {
  if (!waitlistEnabled) return true;
  return user?.access_status === "VIP" || user?.access_status === "ADMIN";
}
