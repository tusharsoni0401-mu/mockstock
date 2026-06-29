import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The SPA talks to the authoritative engine at VITE_SERVER_URL (default :4000).
// In dev we also proxy /api so relative fetches work without CORS friction.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5180, // 5173 is in use; Vite auto-increments if 5180 is busy too — check the printed URL
    proxy: {
      "/api": {
        target: "http://localhost:4000",
        changeOrigin: true,
      },
    },
  },
});
