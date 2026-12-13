import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  build: {
    rollupOptions: { input: ['index.html', 'admin/index.html'] },
  },
  plugins: [react()],
})
