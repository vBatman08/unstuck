// Vite config for the Mac app's planning code: one classic script (IIFE) for JavaScriptCore.
//   npm run build:mac  -> dist-mac/unstuck-core.js   (sets globalThis.UnstuckCore)
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const repo = (p: string) => fileURLToPath(new URL(p, import.meta.url))

export default defineConfig({
  root: repo('./'),
  publicDir: false,
  logLevel: 'warn',
  build: {
    outDir: repo('./dist-mac'),
    emptyOutDir: true,
    target: 'es2020',
    sourcemap: false,
    minify: false,
    modulePreload: false,
    cssCodeSplit: false,
    lib: {
      entry: repo('./src/mac/core.ts'),
      name: 'UnstuckCoreModule',
      formats: ['iife'],
      fileName: () => 'unstuck-core.js',
    },
  },
})
