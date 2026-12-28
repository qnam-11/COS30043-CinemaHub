import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    // Defaults to '/' (Vercel); set VITE_BASE_PATH for subpath hosts such as Mercury
    base: env.VITE_BASE_PATH || '/',
    plugins: [vue()],
  }
})
