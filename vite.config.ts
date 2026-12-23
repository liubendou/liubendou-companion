import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
  build: {
    target: ["es2021", "chrome105", "safari13"],
    minify: "esbuild",
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (/node_modules[\\/](three|postprocessing)[\\/]/.test(id)) {
            return "vendor-3d";
          }
          if (/node_modules[\\/]motion[\\/]/.test(id)) {
            return "vendor-motion";
          }
          if (/node_modules[\\/](gsap|canvas-confetti|sonner)[\\/]/.test(id)) {
            return "vendor-fx";
          }
          return undefined;
        },
      },
    },
  },
});
