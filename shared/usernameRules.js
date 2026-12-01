// Username rules, shared by the API (sign-up, profile change) and the
// website (sign-up form, Settings) so both always agree.
//   - 2 to 15 characters: short enough to show in full next to badges;
//   - only English letters (a–z, A–Z), numbers, "_" and "." — no Georgian
//     letters, spaces, emoji or other symbols;
//   - names differing only in capital letters count as the same name
//     (the API checks that: "Ani" and "ani" can't both exist).
// Members who registered before the 15-character limit keep their longer
// name until they change it (pass it as `current`).
export const USERNAME_MIN = 2;
export const USERNAME_MAX = 15;
export const USERNAME_PATTERN = /^[a-zA-Z0-9_.]+$/;

// Names that could make someone look like Cosmeo staff (scams start there):
// any name containing one of these words, ignoring capitals, dots and "_".
// A member who already has such a name keeps it (pass it as `current`).
export const RESERVED_WORDS = ["cosmeo", "kosmeo", "admin", "moderator", "support", "official", "helpdesk", "system", "staff"];
export function isReservedUsername(name) {
  const plain = String(name || "").toLowerCase().replace(/[._]/g, "");
  return RESERVED_WORDS.some((w) => plain.includes(w)) || /^deleteduser/.test(plain);
}

// → null when fine, else "required" | "short" | "long" | "chars" | "reserved".
export function usernameProblem(name, { current = null } = {}) {
  const value = typeof name === "string" ? name.trim() : "";
  if (!value) return "required";
  if (value.length < USERNAME_MIN) return "short";
  if (!USERNAME_PATTERN.test(value)) return "chars";
  if (value.length > USERNAME_MAX && value !== current) return "long";
  if (value !== current && isReservedUsername(value)) return "reserved";
  return null;
}
