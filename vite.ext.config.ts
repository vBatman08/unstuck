// Vite config for the browser extension (Chrome, Manifest V3). Same src/ as the website, two pages
// (new tab, toolbar popup), no PWA plugin, and a generated manifest.json.
//   npm run build:ext  -> dist-ext/   (load unpacked in chrome://extensions)
//   npm run dev:ext    -> http://localhost:5175/newtab.html and /popup.html (stand-in for chrome.*)
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig, loadEnv } from 'vite'
import { canvasMock } from './dev-api/canvasMock.ts'
import { apiDev } from './vite.config.ts'

const repo = (p: string) => fileURLToPath(new URL(p, import.meta.url))

/** `https://host[:port]` of a URL, or '' when it is blank or not an absolute URL. */
function originOf(url: string): string {
  try {
    return new URL(url).origin
  } catch {
    return ''
  }
}

/** The base manifest plus the server address and website address from the environment. */
function buildManifest(base: Record<string, unknown>, apiUrl: string, siteUrl: string): Record<string, unknown> {
  const manifest: Record<string, unknown> = { ...base }
  const apiOrigin = originOf(apiUrl)
  if (apiOrigin !== '') manifest.host_permissions = [apiOrigin + '/*']
  if (originOf(siteUrl) !== '') {
    const site = new URL(siteUrl).href
    manifest.content_scripts = [{ matches: [site.endsWith('/') ? site + '*' : site + '/*'], js: ['bridge.js'], run_at: 'document_idle' }]
  }
  return manifest
}

function manifestPlugin(apiUrl: string, siteUrl: string): Plugin {
  return {
    name: 'unstuck-ext-manifest',
    apply: 'build',
    generateBundle() {
      const base = JSON.parse(readFileSync(repo('./extension/manifest.base.json'), 'utf8')) as Record<string, unknown>
      const source = JSON.stringify(buildManifest(base, apiUrl, siteUrl), null, 2) + '\n'
      this.emitFile({ type: 'asset', fileName: 'manifest.json', source })
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, repo('./'), 'VITE_')
  const apiUrl = env.VITE_API_URL ?? ''
  const siteUrl = env.VITE_SITE_URL ?? ''
  return {
    // The HTML pages live in extension/; the app source stays in src/ ("/src/..." in the pages).
    root: repo('./extension'),
    envDir: repo('./'),
    publicDir: repo('./extension/public'),
    base: './',
    resolve: { alias: [{ find: /^\/src\//, replacement: repo('./src') + '/' }] },
    define: { 'import.meta.env.VITE_TARGET': JSON.stringify('extension') },
    plugins: [react(), canvasMock(), apiDev(env.VITE_GOOGLE_CLIENT_ID ?? ''), manifestPlugin(apiUrl, siteUrl)],
    server: { port: 5175, strictPort: true, fs: { allow: [repo('./')] } },
    build: {
      outDir: repo('./dist-ext'),
      emptyOutDir: true,
      modulePreload: { polyfill: false },
      rollupOptions: {
        input: { newtab: repo('./extension/newtab.html'), popup: repo('./extension/popup.html') },
      },
    },
  }
})
