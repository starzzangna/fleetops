import { useEffect, useState, useRef } from 'react'
import { empty, merge } from '../shared/stream'
import type { Frame, Totals, Vehicle } from '../shared/model'

type Status = '연결 중' | '실시간 연결' | '복구 중' | '연결 중단'
export function useFleet() {
  const [view, set] = useState({
    list: [] as Vehicle[],
    trend: [] as Totals[],
    last: 0,
    duplicate: 0,
    old: 0,
    gaps: 0,
    replayed: 0,
    epoch: '',
    status: '연결 중' as Status,
    notice: '',
    at: 0,
  })
  const control = useRef((_: boolean) => {})
  useEffect(() => {
    const s = empty()
    let wait = 400,
      stopped = false
    let ws: WebSocket | undefined
    let retry: number, watch: number, reset: number, pull: number
    function status(next: Status) {
      set((v) => ({ ...v, status: next, notice: '' }))
    }
    function schedule() {
      window.clearTimeout(watch)
      status('복구 중')
      retry = window.setTimeout(connect, wait)
      wait = Math.min(wait * 2, 8000)
    }
    function connect() {
      window.clearTimeout(retry)
      const url = new URL('/stream', location.href)
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      url.searchParams.set('epoch', s.epoch)
      url.searchParams.set('after', String(s.last))
      const client = new WebSocket(url)
      ws = client
      const heartbeat = () => {
        window.clearTimeout(watch)
        watch = window.setTimeout(() => {
          if (client === ws) {
            ws = undefined
            client.close()
            schedule()
          }
        }, 8000)
      }
      heartbeat()
      const next = () => {
        if (ws === client && client.readyState === WebSocket.OPEN) client.send('next')
      }
      if (import.meta.env.VITE_HOSTED) client.onopen = next
      client.onclose = () => {
        if (!stopped && client === ws) schedule()
      }
      client.onmessage = (e) => {
        if (stopped || client !== ws) return
        heartbeat()
        const before = s.last
        let frame: Frame
        try {
          frame = JSON.parse(e.data)
          if (!merge(s, frame)) {
            client.close()
            return
          }
        } catch {
          client.close()
          return
        }
        if (import.meta.env.VITE_HOSTED) pull = window.setTimeout(next, 1000)
        wait = 400
        const notice =
          frame.type === 'replay'
            ? `연결 복구 · 누락 ${s.last - before}건 반영`
            : frame.type === 'snapshot' && before
              ? '전체 목록으로 복구'
              : ''
        if (notice) {
          window.clearTimeout(reset)
          reset = window.setTimeout(() => set((v) => ({ ...v, notice: '' })), 6500)
        }
        const update = { ...s, list: Array.from(s.vehicles.values()), trend: frame.trend, at: Date.now() }
        set((v) => ({ ...update, status: '실시간 연결', notice: notice || v.notice }))
      }
    }
    control.current = (pause) => {
      window.clearTimeout(retry)
      window.clearTimeout(watch)
      const prior = ws
      ws = undefined
      prior?.close()
      if (pause) status('연결 중단')
      else {
        status('복구 중')
        connect()
      }
    }
    connect()
    return () => {
      stopped = true
      window.clearTimeout(pull)
      window.clearTimeout(retry)
      window.clearTimeout(watch)
      window.clearTimeout(reset)
      ws?.close()
    }
  }, [])
  return { ...view, control: control.current, live: view.status === '실시간 연결' }
}
