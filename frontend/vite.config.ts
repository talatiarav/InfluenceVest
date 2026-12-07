import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In dev, the browser talks to one origin and Vite forwards /api/* to the services.
// In Docker, nginx does the same job (see nginx.conf).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api/pipeline": { target: process.env.PIPELINE_URL ?? "http://localhost:3003", rewrite: (p) => p.replace(/^\/api\/pipeline/, "") },
      "/api/deals": { target: process.env.FACILITATOR_URL ?? "http://localhost:3002", rewrite: (p) => p.replace(/^\/api\/deals/, "") },
      "/api/oauth": { target: process.env.OAUTH_URL ?? "http://localhost:3001", rewrite: (p) => p.replace(/^\/api\/oauth/, "") },
    },
  },
});
