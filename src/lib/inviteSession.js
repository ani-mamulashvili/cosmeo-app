// sessionStorage key for the invite code a visitor arrived with (/invite/:code).
// Shared by Invite.jsx, App.jsx and AuthContext, kept in its own tiny module so
// pages can be loaded lazily without pulling each other in.
export const INVITE_CODE_KEY = "cosmeo_invite_code";
