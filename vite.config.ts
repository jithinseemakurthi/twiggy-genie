import { defineConfig } from "vite";

const localApi = "http://127.0.0.1:4317";

export default defineConfig({
  server: {
    // Keep the dev frontend on the same browser origin as the local API.
    proxy: { "/api": localApi, "/mcp": localApi },
  },
  define: {
    "import.meta.env.VITE_CATALOG_ONLY": JSON.stringify(
      process.env.VERCEL && !process.env.DATABASE_URL ? "true" : "false",
    ),
  },
});
