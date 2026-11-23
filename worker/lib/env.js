// Environment helpers.
//
// Fail-closed: the Worker treats every environment as PRODUCTION unless it is
// explicitly marked APP_ENV=development (set only for local development, e.g.
// `wrangler dev --var APP_ENV:development` or a git-ignored .dev.vars file).
// A deployment that forgets the variable therefore gets the strict behaviour.
export const isDev = (env) => env?.APP_ENV === "development";

// Thrown when a required production setting is missing or unsafe. The app's
// error handler turns it into a generic 500 without exposing details.
export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = "ConfigError";
  }
}
