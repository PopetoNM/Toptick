import { packageMedia } from './reel-media.js'
import { build } from 'esbuild'
import {
  existsSync,
  readdirSync,
  copyFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
// The release is always a data-free client. Never pick up old output or a calendar snapshot.
if (existsSync('src/news-data.json'))
  throw Error('Remove the legacy calendar from the source build')
if (
  existsSync('dist') &&
  readdirSync('dist').some(
    (name) =>
      ![
        'media',
        'app.js',
        'style.css',
        'LICENSES.txt',
        'index.html',
        'inter.woff2',
        'mark.svg',
        'pine-runtime.js',
      ].includes(name),
  )
)
  throw Error('Unexpected distribution inputs. Build in an empty directory.')
mkdirSync('dist', { recursive: true })
copyFileSync('brand/mark.svg', 'dist/mark.svg')
copyFileSync('src/index.html', 'dist/index.html')
writeFileSync(
  'dist/style.css',
  [
    'style',
    'studio',
    'chart',
    'sessions',
    'order',
    'order-levels',
    'indicators',
    'controls',
    'inspector',
    'flow',
    'tape-flow',
    'btc-flow',
    'news',
    'precision',
    'pine-editor',
    'workspace',
    'toptick',
    'trade-video',
    'journal',
    'interval-picker',
    'workspace-design',
    'analytics',
    'partials',
    'payouts',
    'session-design',
    'beginner-tour',
    'market-data-panel',
    'app-update-controls',
    'micro-history',
    'challenge',
    'grind',
  ]
    .map((name) => readFileSync('src/' + name + '.css', 'utf8'))
    .join('\n'),
)
copyFileSync(
  'node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  'dist/inter.woff2',
)

const files = [
  'pinets',
  'acorn',
  'acorn-walk',
  'astring',
  'lightweight-charts',
  'lucide',
  '@fontsource-variable/inter',
]
const notices = files
  .map((p) => p + '\n' + readFileSync('node_modules/' + p + '/LICENSE', 'utf8'))
  .join('\n\n')
writeFileSync(
  'dist/LICENSES.txt',
  readFileSync('NOTICE.md', 'utf8') +
    '\n\n' +
    readFileSync('windows/encoder/FFmpeg-README.txt', 'utf8') +
    '\n\n' +
    readFileSync('windows/encoder/FFmpeg-LICENSE.txt', 'utf8') +
    '\n\n' +
    readFileSync('windows/portable/NOTICES.txt', 'utf8') +
    '\n\n' +
    readFileSync('licenses/CC-BY-4.0.txt', 'utf8') +
    '\n\n' +
    ['TradingView-NOTICE', 'fancy-canvas', 'inter-authors', 'tslib', 'electron']
      .map((name) => name + '\n' + readFileSync('licenses/' + name + '.txt', 'utf8'))
      .join('\n\n') +
    '\n\n' +
    notices +
    '\n\n' +
    packageMedia(),
)
await build({
  entryPoints: ['src/app.js'],
  bundle: true,
  format: 'iife',
  target: 'safari17',
  minify: true,
  outfile: 'dist/app.js',
})

await build({
  entryPoints: ['src/pine-runtime.js'],
  bundle: true,
  format: 'iife',
  target: 'safari17',
  minify: true,
  outfile: 'dist/pine-runtime.js',
})
