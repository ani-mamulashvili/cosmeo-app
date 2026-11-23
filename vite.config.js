import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  build: {
    // The only file above Vite's 500 kB warning is the iPhone HEIC photo
    // converter, which is loaded on demand (src/lib/imageUtils.js).
    chunkSizeWarningLimit: 1400,
    rollupOptions: {
      output: {
        // Big shared libraries in their own files: they rarely change, so
        // returning visitors keep them cached across Cosmeo updates.
        manualChunks: {
          react: ["react", "react-dom", "wouter"],
          motion: ["framer-motion"],
          i18n: ["i18next", "react-i18next"],
        },
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@assets": path.resolve(__dirname, "./attached_assets"),
    },
  },
  server: {
    host: "0.0.0.0",
    port: 5000,
    allowedHosts: true,
    proxy: {
      // Local API: the Worker under `npm run dev:api` (wrangler dev, port 8787).
      "/api": {
        target: "http://localhost:8787",
        changeOrigin: true,
      },
    },
  },
});
