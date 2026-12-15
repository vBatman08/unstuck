import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import type { Plugin } from 'vite'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'
import { defaultDeps, createSessionFor, handle } from './server/app.ts'
import { toRequest } from './dev-api/node.ts'
import { createMemoryStore } from './server/store-memory.ts'
import type { Env } from './server/types.ts'

async function sendResponse(res: ServerResponse, r: Response): Promise<void> {
  res.statusCode = r.status
  r.headers.forEach((v, k) => res.setHeader(k, v))
  res.end(Buffer.from(await r.arrayBuffer()))
}

/**
 * Dev/preview stand-in for the Cloudflare Function: calls the same handle() from server/ with one
 * in-memory store. Adds POST /api/dev/login { email } here (never in server/app.ts).
 */
export function apiDev(googleClientId: string): Plugin {
  const env: Env = {
    SESSION_SECRET: randomUUID() + randomUUID(),
    KOFI_VERIFICATION_TOKEN: 'dev-kofi-token',
    GOOGLE_CLIENT_ID: googleClientId,
    OWNER_EMAILS: 'owner@example.com',
  }
  const store = createMemoryStore()
  const handler = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname.replace(/\/+$/, '')
    if (!path.startsWith('/api/')) return next()
    try {
      const request = await toRequest(req)
      if (path === '/api/dev/login') {
        let email = ''
        try {
          const b = (await request.json()) as { email?: unknown }
          email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : ''
        } catch {
          email = ''
        }
        if (request.method !== 'POST' || !/^[^@\s]+@[^@\s]+$/.test(email)) {
          return void (await sendResponse(
            res,
            Response.json({ error: 'Use POST with { email }.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } }),
          ))
        }
        const session = await createSessionFor(env, store, defaultDeps, {
          sub: `dev:${email}`,
          email,
        })
        return void (await sendResponse(res, Response.json(session, { headers: { 'Cache-Control': 'no-store' } })))
      }
      await sendResponse(res, await handle(request, env, store))
    } catch {
      res.statusCode = 500
      res.end('{"error":"Something went wrong."}')
    }
  }
  return {
    name: 'unstuck-api-dev',
    configureServer: (server) => void server.middlewares.use(handler),
    configurePreviewServer: (server) => void server.middlewares.use(handler),
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  return {
    // Relative base so the build works from any sub-path (e.g. https://name.github.io/unstuck/).
    base: './',
    plugins: [
      react(),
      apiDev(env.VITE_GOOGLE_CLIENT_ID ?? ''),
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
            {
              src: 'icon-192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'icon-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: 'icon-maskable-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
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
      include: ['src/**/*.test.ts', 'server/**/*.test.ts', 'dev-api/**/*.test.ts'],
    },
  }
})
