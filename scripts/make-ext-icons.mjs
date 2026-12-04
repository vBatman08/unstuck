// Makes the extension toolbar/store icons (16, 32, 48, 128) from the website's icon mark.
// Run: node scripts/make-ext-icons.mjs   (uses sharp). Outputs go to extension/public/ and are committed.
import { mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'extension', 'public')
const svg = await readFile(join(root, 'public', 'favicon.svg'))

await mkdir(out, { recursive: true })
for (const size of [16, 32, 48, 128]) {
  await sharp(svg, { density: 384 }).resize(size, size).png().toFile(join(out, `icon-${size}.png`))
}
console.log('extension icons written to', out)
