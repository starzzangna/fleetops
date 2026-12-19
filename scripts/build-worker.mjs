import { build } from 'vite'
import { readFile, readdir, cp, mkdir } from 'node:fs/promises'
await build({ define: { 'import.meta.env.VITE_HOSTED': 'true' }, build: { outDir: 'dist/client' } })
const files = {}
for (const path of [
  'index.html',

  ...(await readdir('dist/client/assets')).map((p) => `assets/${p}`),
]) {
  files[`/${path}`] = await readFile(`dist/client/${path}`, path.endsWith('woff2') ? 'base64' : 'utf8')
}
await build({
  define: { __FILES__: JSON.stringify(files) },
  build: {
    outDir: 'dist/server',
    copyPublicDir: false,
    target: 'es2022',
    lib: { entry: 'server/worker.ts', formats: ['es'], fileName: () => 'index.js' },
  },
})
await mkdir('dist/.openai', { recursive: true })
await cp('drizzle', 'dist/.openai/drizzle', { recursive: true })
if (process.argv.includes('--hosted')) await cp('.openai/hosting.json', 'dist/.openai/hosting.json')
