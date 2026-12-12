// Test accounts and data of the LOCAL test site (scripts/test-site.mjs),
// shared with the browser tests (tests/e2e/). Every password here is a fixed
// TEST value that only exists in the local test database; it is not a real
// credential and is not used anywhere else.
export const TEST_PASSWORD = "TestSite-2026-local";
export const TEST_ADMIN_PASSWORD = "TestSite-Admin-2026-local";
export const TEST_INVITE = "TESTSITE";
export const ADMIN_GATE_PATH = "/secret-admin-gate"; // src/App.jsx ADMIN_LOGIN_PATH

export const TEST_ACCOUNTS = {
  alice: { username: "alice", email: "alice@test.local", password: TEST_PASSWORD, about: "seller with 2 listings, a chat with bob" },
  bob: { username: "bob", email: "bob@test.local", password: TEST_PASSWORD, about: "buyer and seller (a rental), a chat with alice" },
  carol: { username: "carol", email: "carol@test.local", password: TEST_PASSWORD, about: "seller with 1 listing, no chats" },
  // For tests that change account settings such as the password (so no other
  // test's sign-in is affected). No listings, no chats.
  erin: { username: "erin", email: "erin@test.local", password: TEST_PASSWORD, about: "spare account for settings tests" },
  owner: { username: "owner", email: "owner@test.local", password: TEST_ADMIN_PASSWORD, about: `admin: sign in at ${ADMIN_GATE_PATH}` },
};

// [seller, title, category, sale price, rent price per day, photo colour].
// Created in this order, so on a fresh test site listing 1 is alice's costume.
export const TEST_LISTINGS = [
  ["alice", "Genshin Raiden Shogun full costume", "outfit", 250, null, "#7b5fd1"],
  ["alice", "Silver long wig, heat resistant", "wig", 60, null, "#c8c8d0"],
  ["bob", "Naruto Hokage cloak for rent", "outfit", null, 30, "#e07b2a"],
  ["bob", "Foam Master Sword prop", "prop", 45, 15, "#3a8f5c"],
  ["carol", "Sailor Moon boots size 38", "shoes", 80, null, "#d23c6e"],
];

// The first chat: bob asks alice about listing 1, she answers.
export const TEST_CHAT = ["Hi! Is this still available?", "Yes, it is!"];
export const TEST_EVENT_TITLE = "Tbilisi Cosplay Fest";
