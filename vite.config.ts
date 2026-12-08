import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// One code base for the web version and the Windows app:
// base './' makes the built files work from any folder (Electron loads them locally).
export default defineConfig({
  base: './',
  plugins: [react()],
  optimizeDeps: {
    include: ['react', 'react-dom/client', 'react/jsx-runtime', 'three'],
  },
  server: {
    port: 5173,
    open: true,
    watch: { ignored: ['**/node_modules/**', '**/dist/**', '**/release/**'] },
  },
  preview: { port: 4173, open: true },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 2000,
  },
})
