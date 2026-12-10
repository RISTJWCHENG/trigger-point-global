import react from "@vitejs/plugin-react";
import path from "path";
import { defineConfig } from "vite";

export default defineConfig({
  root: path.resolve(__dirname),
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "../src"),
      "next/link": path.resolve(__dirname, "shims/link.tsx"),
      "next/navigation": path.resolve(__dirname, "shims/navigation.tsx"),
    },
  },
  css: {
    postcss: path.resolve(__dirname, "../postcss.config.js"),
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
  },
});
