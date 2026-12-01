// How another member's name is shown. The server labels a deleted account
// "Deleted User" (worker/routes/messages.js, reviews.js); the pages show a
// translated label instead. Pure (no imports), tested in
// tests/worker/site-sweep.test.mjs.
const DELETED_USER = "Deleted User";

export const isDeletedMember = (name) => name === DELETED_USER;

// `t` is i18next's t(); `fallbackKey` is used when there is no name at all.
export function memberName(name, t, fallbackKey = "seller") {
  if (!name) return t(fallbackKey);
  return isDeletedMember(name) ? t("deleted_member") : name;
}
