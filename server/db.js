import pg from "pg";
const { Pool } = pg;

const IS_PRODUCTION = process.env.NODE_ENV === "production";

// sslmode values that would weaken or switch off certificate verification.
const INSECURE_SSLMODES = new Set(["disable", "allow", "prefer", "no-verify"]);

function fatal(message) {
  // Never include the connection string (it contains the database password).
  console.error(`[db] FATAL: ${message}`);
  process.exit(1);
}

// Builds the pool's connection settings.
//
// Production fails closed on TLS:
//   - DATABASE_URL must be set and parse as a postgres:// URL.
//   - Anything in it that asks for weaker TLS refuses startup: sslmode=
//     disable/allow/prefer/no-verify, ssl=0/false, or uselibpqcompat (under
//     which pg treats sslmode=require as "encrypt but don't verify").
//   - The URL's own TLS parameters are then removed and replaced with an
//     explicit { rejectUnauthorized: true }, so Node verifies the server
//     certificate against its trusted CAs AND checks that it matches the
//     hostname. (pg lets connection-string parameters override the ssl
//     object passed here, which is why they are removed rather than trusted.)
//   - channel_binding=require in the URL turns on pg's enableChannelBinding
//     (SCRAM-SHA-256-PLUS); pg ignores the URL parameter itself.
//
// Local development keeps the previous behaviour: the connection string's own
// sslmode (if any) decides.
function buildConnectionConfig() {
  const raw = process.env.DATABASE_URL;
  if (!IS_PRODUCTION) return { connectionString: raw, ssl: false };

  if (!raw) fatal("DATABASE_URL is not set.");

  let url;
  try {
    url = new URL(raw);
  } catch {
    fatal("DATABASE_URL is not a valid URL (value not shown).");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    fatal("DATABASE_URL must start with postgres:// or postgresql://.");
  }

  const params = url.searchParams;
  const sslmode = (params.get("sslmode") || "").toLowerCase();
  if (INSECURE_SSLMODES.has(sslmode)) {
    fatal(`DATABASE_URL has sslmode=${sslmode}; production requires a verified TLS connection.`);
  }
  const sslParam = (params.get("ssl") || "").toLowerCase();
  if (sslParam === "0" || sslParam === "false" || sslParam === "no-verify") {
    fatal(`DATABASE_URL has ssl=${sslParam}; production requires a verified TLS connection.`);
  }
  if (params.has("uselibpqcompat")) {
    fatal("DATABASE_URL must not set uselibpqcompat (it makes sslmode=require skip certificate verification).");
  }
  for (const key of ["sslcert", "sslkey", "sslrootcert"]) {
    if (params.has(key)) fatal(`DATABASE_URL parameter ${key} is not supported; TLS is configured in server/db.js.`);
  }

  const channelBinding = (params.get("channel_binding") || "").toLowerCase();
  for (const key of ["sslmode", "ssl", "channel_binding"]) params.delete(key);

  return {
    connectionString: url.toString(),
    ssl: { rejectUnauthorized: true },
    enableChannelBinding: channelBinding === "require" || channelBinding === "prefer",
  };
}

const pool = new Pool({
  ...buildConnectionConfig(),
  // Render (Frankfurt) and the Neon pooler (Frankfurt) are close, so a fresh
  // connection is cheap. Keep idle connections briefly instead of for minutes.
  idleTimeoutMillis: 30 * 1000,
  // Fail a request instead of hanging if the database can't be reached.
  // Waking a scaled-to-zero Neon compute takes a few hundred milliseconds.
  connectionTimeoutMillis: 10 * 1000,
  keepAlive: true,
});

// A connection can be dropped by the database provider (for example when Neon
// scales to zero). pg surfaces that as an 'error' event on the pool; without a
// listener it crashes the whole process. Log it and let the pool create a
// fresh connection on the next query.
pool.on("error", (err) => {
  console.error("Postgres pool error (idle client):", err.message);
});

// Defence in depth for production: every new connection must be on a TLS
// socket whose certificate Node verified. If that is ever not the case, stop
// instead of talking to an unverified server.
if (IS_PRODUCTION) {
  let reported = false;
  pool.on("connect", (client) => {
    const socket = client.connection?.stream;
    const verified = Boolean(socket && socket.encrypted && socket.authorized === true);
    if (!verified) {
      const reason = socket?.authorizationError ? ` (${socket.authorizationError})` : "";
      fatal(`database connection is not using a verified TLS certificate${reason}. Refusing to continue.`);
    }
    if (!reported) {
      reported = true;
      const protocol = typeof socket.getProtocol === "function" ? socket.getProtocol() : "TLS";
      console.log(
        `[db] TLS verified: certificate chain and hostname checked (${protocol})` +
        (client.enableChannelBinding ? "; channel binding requested" : "")
      );
    }
  });
}

// No periodic keep-alive query: it kept the Neon compute awake (and using the
// free plan's compute hours) for as long as the server was running.

export default pool;
