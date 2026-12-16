import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          "vendor-react": ["react", "react-dom"],
          "vendor-charts": ["lightweight-charts"],
          "vendor-motion": ["motion"],
          "vendor-icons": ["lucide-react"],
        },
      },
    },
  },
  server: {
    port: 5174,
    proxy: {
      "/api/onyx-rpc": {
        target: "https://gno.rpc.testnet.cumulo.me:443",
        changeOrigin: true,
        secure: true,
        rewrite: (path) => path.replace(/^\/api\/onyx-rpc/, ""),
      },
      "/api/mainnet-rpc": {
        target: "https://rpc.gno.land:443",
        changeOrigin: true,
        secure: true,
        rewrite: (path) => path.replace(/^\/api\/mainnet-rpc/, ""),
      },
      "/api/local-rpc": {
        target: "http://127.0.0.1:26657",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/local-rpc/, ""),
      },
      "/api/bolt": {
        target: "https://astro-oracle-six.vercel.app/api/bolt",
        changeOrigin: true,
        secure: true,
        rewrite: (path) => path.replace(/^\/api\/bolt/, ""),
      },
      "/api/pull": {
        target: "https://astro-oracle-six.vercel.app/api/pull",
        changeOrigin: true,
        secure: true,
        rewrite: (path) => path.replace(/^\/api\/pull/, ""),
      },
      "/api/indexer": {
        target: "http://127.0.0.1:8092",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/indexer/, ""),
      },
      "/api/rfq": {
        target: "http://127.0.0.1:8093",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api\/rfq/, ""),
      },
    },
  },
});
