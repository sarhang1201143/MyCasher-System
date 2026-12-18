import { build } from 'vite'
import { writeFileSync, readFileSync, readdirSync } from 'node:fs'

const photos = Object.fromEntries(
  readdirSync('public/products').map((name) => [
    '/products/' + name,
    'data:image/webp;base64,' + readFileSync('public/products/' + name).toString('base64'),
  ]),
)
const logo = 'data:image/svg+xml;base64,' + readFileSync('public/logo.svg').toString('base64')
const result = await build({
  mode: 'offline',
  define: { __PRODUCT_PHOTOS__: JSON.stringify(photos) },
  build: { write: false, assetsInlineLimit: 1_000_000, modulePreload: false },
})
const output = Array.isArray(result) ? result[0].output : result.output
const scripts = output.filter((file) => file.type === 'chunk')
if (scripts.length !== 1) throw Error('Expected one inline script')
const code = scripts[0].code.replaceAll('/logo.svg', logo).replace(/<\/script/gi, '<\\/script')
const css = output
  .filter((file) => file.fileName.endsWith('.css'))
  .map((file) => file.source)
  .join('\n')
const license = readdirSync('licenses')
  .map((f) => f + '\n' + readFileSync('licenses/' + f, 'utf8'))
  .join('\n\n')
  .replaceAll('--', '—')
const html = readFileSync('index.html', 'utf8')
  .replace('/logo.svg', logo)
  .replace(
    '<meta charset="UTF-8" />',
    () => `<meta charset="UTF-8" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
    <style>${css}</style>`,
  )
  .replace(
    '<script type="module" src="/src/main.tsx"></script>',
    () => `<script type="module">${code}</script>`,
  )
  .replace('</html>', () => `</html>\n<!--\n${license}\n-->`)
writeFileSync('Cashier.html', html)
console.log('Saved Cashier.html with all assets embedded.')
