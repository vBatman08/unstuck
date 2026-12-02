// Generates the app icons from one SVG mark: a soft disc with a check, "one step done".
// Run: node scripts/make-icons.mjs   (uses sharp). Outputs go to public/ and are committed.
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public')
const ACCENT = '#a9461f'
const CREAM = '#fffdf9'

/** 512x512 artwork. `rounded` draws a rounded-square tile; otherwise full-bleed. Mark sits inside the 80% maskable safe zone. */
function svg({ rounded }) {
  const bg = rounded
    ? `<rect width="512" height="512" rx="116" fill="${ACCENT}"/>`
    : `<rect width="512" height="512" fill="${ACCENT}"/>`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  ${bg}
  <circle cx="256" cy="256" r="150" fill="${CREAM}"/>
  <path d="M190 262 L238 310 L328 208" fill="none" stroke="${ACCENT}" stroke-width="40" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`
}

async function png(name, size, opts) {
  await sharp(Buffer.from(svg(opts))).resize(size, size).png().toFile(join(root, name))
}

await mkdir(root, { recursive: true })
await writeFile(join(root, 'favicon.svg'), svg({ rounded: true }))
await png('icon-192.png', 192, { rounded: true })
await png('icon-512.png', 512, { rounded: true })
await png('icon-maskable-512.png', 512, { rounded: false })
await png('apple-touch-icon.png', 180, { rounded: false })
console.log('icons written to', root)
