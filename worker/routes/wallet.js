// /api/wallet — a member's balance (port of server/routes/wallet.js).
//
// Behind apiGate (logged-in VIP/ADMIN, or everyone once PUBLIC_LAUNCH=true).
//
// IMPORTANT — withdrawals are deliberately NOT ported. The old server's
// "withdraw" only lowered the balance number and replied "being processed":
// it stored no withdrawal request and no bank details, so nobody could ever
// pay it out (and nothing in the app adds money to a balance yet). Until real
// payouts exist (payment provider, withdrawal records, admin review), the
// endpoint answers 501 and never changes a balance.
import { Hono } from "hono";
import { first } from "../lib/db.js";

export const WITHDRAWALS_UNAVAILABLE =
  "Withdrawals are not available yet. Your balance has not been changed.";

const wallet = new Hono();
const round2 = (n) => Math.round(Number(n) * 100) / 100;

// GET /api/wallet → { balance }
wallet.get("/", async (c) => {
  const row = await first(c.env.DB, "SELECT balance FROM users WHERE id = ?1", c.get("userId"));
  if (!row) return c.json({ error: "User not found" }, 404);
  return c.json({ balance: round2(row.balance) });
});

// POST /api/wallet/withdraw → 501 (see the note above)
wallet.post("/withdraw", (c) => c.json({ error: WITHDRAWALS_UNAVAILABLE }, 501));

export default wallet;
