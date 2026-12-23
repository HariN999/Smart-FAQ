import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

function redirectRootToAdmin() {
  const redirect = (req, res, next) => {
    const pathname = (req.url || '').split('?')[0]
    if (pathname === '/' || pathname === '/index.html') {
      res.statusCode = 302
      res.setHeader('Location', '/admin/')
      res.end()
      return
    }
    next()
  }
  return {
    name: 'redirect-root-to-admin',
    configureServer(server) {
      server.middlewares.use(redirect)
    },
    configurePreviewServer(server) {
      server.middlewares.use(redirect)
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  build: {
    rollupOptions: { input: ['index.html', 'admin/index.html'] },
  },
  plugins: [react(), redirectRootToAdmin()],
})
