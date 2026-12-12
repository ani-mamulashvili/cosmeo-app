// Code checker (ESLint). Run: npm run lint
// Catches mistakes such as unused or undefined variables and broken React
// hook rules before they reach the site. It does not reformat code.
import js from "@eslint/js";
import globals from "globals";
import react from "eslint-plugin-react";
import reactHooks from "eslint-plugin-react-hooks";

const unusedVars = ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrors: "none", ignoreRestSiblings: true }];

export default [
  // .claude/ (the safety guard) and the archived guard copies are checked by the
  // guard audit itself (docs/PROJECT_HANDOVER.md → "How to verify"), not here.
  { ignores: ["dist/", "node_modules/", ".wrangler/", ".claude/", "tests/guard/handoff/", "playwright-report/", "test-results/"] },
  js.configs.recommended,

  // Website (React, runs in the browser)
  {
    files: ["src/**/*.{js,jsx}"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    settings: { react: { version: "18.3" } },
    plugins: { react, "react-hooks": reactHooks },
    rules: {
      ...react.configs.recommended.rules,
      ...react.configs["jsx-runtime"].rules,
      ...reactHooks.configs.recommended.rules,
      "react/prop-types": "off",
      "react/no-unescaped-entities": "off",
      "no-unused-vars": unusedVars,
    },
  },

  // Server (Cloudflare Worker) and code shared with it
  {
    files: ["worker/**/*.js", "shared/**/*.js"],
    languageOptions: { ecmaVersion: "latest", sourceType: "module", globals: { ...globals.serviceworker, ...globals.es2024 } },
    rules: { "no-unused-vars": unusedVars },
  },

  // Tools, tests and build settings (Node.js)
  {
    files: ["scripts/**/*.mjs", "tests/**/*.mjs", "*.config.js"],
    languageOptions: { ecmaVersion: "latest", sourceType: "module", globals: globals.node },
    rules: { "no-unused-vars": unusedVars },
  },

  // Browser tests (Playwright): Node.js, plus small functions that run inside the page
  {
    files: ["tests/e2e/**/*.mjs"],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
];
