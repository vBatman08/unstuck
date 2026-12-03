import type { IncomingMessage, ServerResponse } from 'node:http'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

const MAX_BYTES = 2 * 1024 * 1024
const PRIVATE_HOST = /^(localhost|.*\.local|.*\.internal|.*\.localhost|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$|\[?f[cd][0-9a-f]{2}:|\[?fe80:)/i

function send(res: ServerResponse, status: number, body: string, type = 'application/json') {
  res.statusCode = status
  res.setHeader('Content-Type', type)
  res.setHeader('Cache-Control', 'no-store')
  res.end(body)
}
const fail = (res: ServerResponse, status: number, error: string) => send(res, status, JSON.stringify({ error }))

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const c of req) {
    size += (c as Buffer).length
    if (size > 16 * 1024) throw new Error('too large')
    chunks.push(c as Buffer)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

/**
 * Dev/preview stand-in for functions/api/ics.ts: POST /api/ics {url}. https only, fetched server-side,
 * 2 MB cap, must contain BEGIN:VCALENDAR, answered as text/calendar. The feed URL is a secret and is
 * never logged.
 */
function icsProxy(): Plugin {
  const handler = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (!req.url || new URL(req.url, 'http://x').pathname !== '/api/ics') return next()
    if (req.method !== 'POST') return fail(res, 405, 'Use POST.')
    let target: URL
    try {
      const body = (await readJson(req)) as { url?: unknown }
      if (typeof body.url !== 'string') return fail(res, 400, 'Missing url.')
      target = new URL(body.url.trim().replace(/^webcal:/i, 'https:'))
    } catch {
      return fail(res, 400, 'Invalid request.')
    }
    if (target.protocol !== 'https:') return fail(res, 400, 'Only https links are allowed.')
    if (PRIVATE_HOST.test(target.hostname)) return fail(res, 400, 'That address is not allowed.')
    try {
      const upstream = await fetch(target, { redirect: 'follow', signal: AbortSignal.timeout(15000), headers: { Accept: 'text/calendar, text/plain, */*' } })
      if (!upstream.ok) return fail(res, 502, `The calendar server answered ${upstream.status}.`)
      if (new URL(upstream.url).protocol !== 'https:') return fail(res, 502, 'Redirected to a non-https address.')
      const declared = Number(upstream.headers.get('content-length') ?? 0)
      if (declared > MAX_BYTES) return fail(res, 413, 'Calendar is larger than 2 MB.')
      const reader = upstream.body?.getReader()
      if (!reader) return fail(res, 502, 'Empty response.')
      const parts: Uint8Array[] = []
      let total = 0
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        total += value.length
        if (total > MAX_BYTES) {
          await reader.cancel()
          return fail(res, 413, 'Calendar is larger than 2 MB.')
        }
        parts.push(value)
      }
      const text = Buffer.concat(parts).toString('utf8')
      if (!text.includes('BEGIN:VCALENDAR')) return fail(res, 422, 'That link is not a calendar feed.')
      send(res, 200, text, 'text/calendar; charset=utf-8')
    } catch {
      fail(res, 502, 'Could not reach the calendar.')
    }
  }
  return {
    name: 'unstuck-ics-proxy',
    configureServer: (server) => void server.middlewares.use(handler),
    configurePreviewServer: (server) => void server.middlewares.use(handler),
  }
}

// https://vite.dev/config/
export default defineConfig({
  // Relative base so the build works from any sub-path (e.g. https://name.github.io/unstuck/).
  base: './',
  plugins: [
    react(),
    icsProxy(),
    VitePWA({
      strategies: 'generateSW',
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon.png', 'icon-192.png'],
      manifest: {
        name: 'Unstuck',
        short_name: 'Unstuck',
        description: 'A calm schedule planner for students: one clear next step.',
        lang: 'en',
        display: 'standalone',
        orientation: 'portrait',
        start_url: './#/today',
        scope: './',
        id: './',
        theme_color: '#f5f4ef',
        background_color: '#f5f4ef',
        categories: ['education', 'productivity'],
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'],
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/\/api\//],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
      },
    }),
  ],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
