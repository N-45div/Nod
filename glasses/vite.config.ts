import { defineConfig } from 'vite'

// In development the glasses app talks to the server through Vite's proxy at /ws,
// so the simulator (and a phone using `evenhub qr`) only ever reach one origin.
const server = process.env.NOD_SERVER_HTTP ?? 'http://localhost:8787'

export default defineConfig({
  server: {
    host: true,
    port: 5173,
    fs: { allow: ['..'] },
    proxy: {
      '/ws': { target: server, ws: true, changeOrigin: true },
    },
  },
  build: { target: 'esnext' },
})
