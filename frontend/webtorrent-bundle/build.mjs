// Compila webtorrent per il browser in public/webtorrent-lib/ (file statici, caricati solo dal player).
import { build } from 'esbuild'
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const out = new URL('../public/webtorrent-lib/', import.meta.url).pathname
mkdirSync(out, { recursive: true })

await build({
  entryPoints: ['entry.js'],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2020', 'chrome90', 'safari15', 'firefox90'],
  minify: true,
  outfile: out + 'webtorrent.bundle.js',
  mainFields: ['browser', 'module', 'main'],
  conditions: ['browser', 'import', 'default'],
  define: { global: 'globalThis', 'process.env.NODE_DEBUG': 'false' },
  inject: ['./shims.js'],
  alias: { stream: 'readable-stream', events: 'events', path: 'path-browserify' },
  legalComments: 'none',
  logLevel: 'warning',
})

const pkgDir = require.resolve('webtorrent/package.json').replace(/package\.json$/, '')
copyFileSync(pkgDir + 'dist/sw.min.js', out + 'sw.min.js')
copyFileSync(pkgDir + 'LICENSE', out + 'LICENSE')
const version = JSON.parse(readFileSync(pkgDir + 'package.json', 'utf8')).version
writeFileSync(out + 'VERSION', 'webtorrent ' + version + ' (https://github.com/webtorrent/webtorrent, MIT)\n')
console.log('webtorrent ' + version + ' -> ' + out)
