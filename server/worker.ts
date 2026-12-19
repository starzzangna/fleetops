import { confirm, history, stream, type DB } from './cloud.ts'
declare const __FILES__: Record<string, string>
declare const WebSocketPair: new () => [WebSocket, WebSocket & { accept: () => void }]
const files = __FILES__
const headers = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
}
export default {
  async fetch(req: Request, { DB: db }: { DB: DB }) {
    const url = new URL(req.url)
    const q = url.searchParams
    const json = (body: unknown, status = 200) => Response.json(body, { headers, status })
    try {
      if (url.pathname === '/stream') {
        if (
          req.headers.get('Origin') !== url.origin ||
          req.headers.get('Upgrade')?.toLowerCase() !== 'websocket'
        )
          return json({}, 403)
        const [client, server] = new WebSocketPair()
        server.accept()
        let epoch = q.get('epoch') || '',
          after = Number(q.get('after')),
          first = true,
          busy = false,
          lastRequest = 0
        server.addEventListener('message', async (e) => {
          if (e.data !== 'next' || busy || Date.now() - lastRequest < 400) {
            server.close(1008, 'busy')
            return
          }
          busy = true
          lastRequest = Date.now()
          try {
            const frame = await stream(db, epoch, after, first)
            first = false
            epoch = frame.epoch
            after = frame.last
            if (server.readyState === 1) server.send(JSON.stringify(frame))
          } catch {
            if (server.readyState === 1) server.close(1011, 'retry')
          } finally {
            busy = false
          }
        })
        server.addEventListener('close', () => {
          if (server.readyState < 2) server.close()
        })
        return new Response(null, { status: 101, webSocket: client } as ResponseInit)
      }
      if (url.pathname === '/api/confirm' && req.method === 'POST') {
        if (req.headers.get('Origin') !== url.origin || req.headers.get('x-fleet') !== 'confirm')
          return json({}, 403)
        const seq = await confirm(db, q)
        return seq ? json({ seq }) : json({}, 409)
      }
      if (url.pathname === '/api/history' && req.method === 'GET') {
        const result = await history(db, q)
        return result ? json(result) : json({}, 400)
      }
      if (req.method !== 'GET') return json({}, 405)
      const path = url.pathname === '/' ? '/index.html' : url.pathname
      if (!Object.hasOwn(files, path)) return json({}, 404)
      const font = path.endsWith('woff2')
      const mime = font
        ? 'font/woff2'
        : path.endsWith('.js')
          ? 'text/javascript'
          : path.endsWith('.css')
            ? 'text/css'
            : 'text/html;charset=utf-8'
      return new Response(font ? Uint8Array.from(atob(files[path]), (c) => c.charCodeAt(0)) : files[path], {
        headers: {
          ...headers,
          'Content-Type': mime,
          'Cache-Control': path.startsWith('/assets/') ? 'public,max-age=31536000,immutable' : 'no-cache',
        },
      })
    } catch {
      return json({ error: '잠시 뒤 다시 시도하세요.' }, 503)
    }
  },
}
