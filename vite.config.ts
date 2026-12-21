import { defineConfig } from "vite";
export default defineConfig({
  define: {
    "import.meta.env.VITE_CATALOG_ONLY": JSON.stringify(
      process.env.VERCEL && !process.env.DATABASE_URL ? "true" : "false",
    ),
  },
});
