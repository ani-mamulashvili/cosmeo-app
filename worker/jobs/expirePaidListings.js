// Daily: an extra (paid) listing whose 30 days ran out is hidden again and
// marked "waiting for payment", so its seller can renew it (worker/routes/payments.js).
// Free listings (paid_until NULL) are never touched.
export async function expirePaidListings(env) {
  const res = await env.DB.prepare(
    `UPDATE listings SET is_active = 0, awaiting_payment = 1
     WHERE paid_until IS NOT NULL AND paid_until < strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       AND status = 'active' AND is_active = 1`
  ).run();
  const n = res.meta?.changes ?? 0;
  if (n) console.log(`[paid-listings] ${n} extra listing(s) expired`);
  return n;
}
