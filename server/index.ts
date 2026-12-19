import { createServer } from 'node:http'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve, extname, sep } from 'node:path'
import { WebSocketServer, WebSocket } from 'ws'
import { openStore } from './store.ts'
import { kinds, type Frame } from '../shared/model.ts'

function setting(key: string, fallback: number, max: number) {
  const n = Number(process.env[key] ?? fallback)
  if (!Number.isInteger(n) || n < 1 || n > max) throw Error(key)
  return n
}
const render = process.env.RENDER === 'true'
const host = process.env.HOST || (render ? '0.0.0.0' : '127.0.0.1')
const file = process.env.FLEET_DB || 'data/fleet.sqlite'
mkdirSync(dirname(file), { recursive: true })
const size = setting('FLEET_SIZE', 24, 5000)
const rate = setting('FLEET_RATE', Math.min(6, size), size)
const port = setting('PORT', 4390, 65535)
const store = openStore(file, size)
const root = resolve('dist')
const dev = process.argv.includes('--dev')
  ? await (await import('vite')).createServer({
      server: { middlewareMode: true, hmr: { port: 4391 } },
      appType: 'spa',
    })
  : null
const ws = new WebSocketServer({ noServer: true, maxPayload: 1024 })
function publish(frame: Frame) {
  const message = JSON.stringify(frame)
  for (const client of ws.clients) {
    if (client.bufferedAmount > 2_000_000) client.terminate()
    else if (client.readyState === WebSocket.OPEN) client.send(message)
  }
}
const types: Record<string, string> = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
}
const server = createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'no-referrer')
  function json(body: unknown, status = 200) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(body))
  }
  try {
    const url = new URL(req.url || '/', 'http://localhost')
    const path = url.pathname
    const q = url.searchParams
    if (path === '/healthz' && (req.method === 'GET' || req.method === 'HEAD')) {
      store.db.prepare('SELECT epoch FROM meta').get()
      return json({ ok: true })
    }
    if (path === '/api/history' && req.method === 'GET') {
      const id = q.get('id') || ''
      const kind = q.get('kind') || ''
      const minutes = Number(q.get('minutes') || 0)
      const through = Number(q.get('through') || store.last)
      const since = Number(q.get('since') || (minutes ? Date.now() - minutes * 60000 : 0))
      if (
        !Number.isSafeInteger(through) ||
        through < 0 ||
        through > store.last ||
        !Number.isSafeInteger(since) ||
        since < 0
      )
        return json({}, 400)
      const before = Number(q.get('before') || Number.MAX_SAFE_INTEGER)
      if (
        (id && !store.vehicles.has(id)) ||
        (kind && !Object.hasOwn(kinds, kind)) ||
        ![0, 5, 60, 1440].includes(minutes) ||
        !Number.isSafeInteger(before) ||
        before < 1
      )
        return json({ error: '잘못된 조회 조건' }, 400)
      return json(store.history(id, kind, since, before, through))
    }
    if (req.method === 'POST' && path === '/api/confirm') {
      if (
        !req.headers.origin ||
        ![`http://${req.headers.host}`, `https://${req.headers.host}`].includes(req.headers.origin) ||
        req.headers['x-fleet'] !== 'confirm'
      )
        return json({}, 403)
      const frame =
        q.get('epoch') === store.epoch ? store.confirm(q.get('id') || '', Number(q.get('alarm'))) : null
      if (!frame) return json({ error: '이미 처리되었거나 만료된 경보입니다.' }, 409)
      publish(frame)
      return json({ seq: frame.last })
    }
    if (req.method !== 'GET' || path.startsWith('/api/')) return json({}, 404)
    if (dev) return dev.middlewares(req, res)
    const target = resolve(root, `.${path === '/' ? '/index.html' : path}`)
    if (!target.startsWith(root + sep) || !types[extname(target)]) return json({}, 404)
    const bytes = readFileSync(target)
    res.writeHead(200, { 'Content-Type': types[extname(target)], 'X-Content-Type-Options': 'nosniff' })
    res.end(bytes)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return json({}, 404)
    console.error(e)
    json({ error: '요청 처리 실패' }, 500)
  }
})
server.on('upgrade', (req, socket, head) => {
  let u: URL
  try {
    u = new URL(req.url || '/', 'http://localhost')
  } catch {
    socket.destroy()
    return
  }
  if (
    u.pathname !== '/stream' ||
    !req.headers.origin ||
    ![`http://${req.headers.host}`, `https://${req.headers.host}`].includes(req.headers.origin)
  ) {
    socket.destroy()
    return
  }
  ws.handleUpgrade(req, socket, head, (client) => {
    client.on('error', () => client.terminate())
    const frame = store.sync(u.searchParams.get('epoch') || '', Number(u.searchParams.get('after')))
    client.send(JSON.stringify(frame))
  })
})
// 시연 서버가 장시간 방치될 때 무의미한 위치 이력 생성을 멈춥니다.
let lastClient = Date.now()
ws.on('headers', () => {
  lastClient = Date.now()
})
setInterval(() => {
  if (ws.clients.size) lastClient = Date.now()
  if (Date.now() - lastClient > 120000) return
  try {
    publish(store.tick(rate))
  } catch (e) {
    console.error(e)
  }
}, 1000)
server.listen(port, host, () =>
  console.log(`FleetOps http://${host}:${port} · ${size}대 · 초당 ${rate}건`),
)
