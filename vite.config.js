import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// El renderer se sirve desde ./src y se compila a ./dist.
// base: './' es imprescindible para que Electron cargue los assets
// con rutas relativas desde el sistema de archivos (file://).
export default defineConfig({
  root: 'src',
  base: './',
  plugins: [react()],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    strictPort: true,
  },
})
