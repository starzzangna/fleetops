import { useState, useEffect, useRef } from 'react'
import {
  RefreshCw,
  MapPin,
  ArrowLeftRight,
  ShieldCheck,
  TriangleAlert,
  ChevronRight,
  ChevronLeft,
} from 'lucide-react'
import { kinds, states, type HistoryRow, type Vehicle } from '../shared/model'

export function time(at: number) {
  return new Date(at).toLocaleTimeString('ko-KR', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'Asia/Seoul',
  })
}
const icons = { alert: TriangleAlert, change: ArrowLeftRight, position: MapPin, ack: ShieldCheck }
export function History({
  list,
  params,
  change,
  choose,
}: {
  list: Vehicle[]
  params: URLSearchParams
  change: (p: Record<string, string>) => void
  choose: (id: string) => void
}) {
  const [result, setResult] = useState<{
    rows: HistoryRow[]
    more: boolean
    through: number
    since: number
    summary?: { signals: number; avgSpeed: number; maxSpeed: number; alerts: number }
  }>()
  const [failed, fail] = useState(false)
  const [version, bump] = useState(0)
  const selected = params.get('vehicle') || ''
  const id = list.some((v) => v.id === selected) ? selected : ''
  const kind = Object.hasOwn(kinds, params.get('kind') || '') ? params.get('kind') || '' : ''
  const minutes = ['5', '60', '1440'].includes(params.get('minutes') || '') ? params.get('minutes') || '' : ''
  const criteria = JSON.stringify([id, kind, minutes])
  const [pages, stack] = useState<number[]>([])
  const previous = useRef(criteria)
  const reset = previous.current !== criteria
  const before = reset ? undefined : pages.at(-1)
  const snapshot = useRef<{ through: number; since: number } | null>(null)
  useEffect(() => {
    if (previous.current !== criteria) {
      previous.current = criteria
      snapshot.current = null
      stack([])
    }
    const abort = new AbortController()
    const timeout = setTimeout(() => abort.abort('timeout'), 8000)
    const query = new URLSearchParams({ id, kind, minutes })
    if (snapshot.current) {
      query.set('through', String(snapshot.current.through))
      query.set('since', String(snapshot.current.since))
    }
    if (before) query.set('before', String(before))
    setResult(undefined)
    fail(false)
    fetch(`/api/history?${query}`, { signal: abort.signal })
      .then((r) => {
        if (!r.ok) throw Error()
        return r.json()
      })
      .then((data) => {
        if (!abort.signal.aborted) {
          snapshot.current = { through: data.through, since: data.since }
          setResult(data)
        }
      })
      .catch(() => {
        if (!abort.signal.aborted || abort.signal.reason === 'timeout') fail(true)
      })
      .finally(() => clearTimeout(timeout))
    return () => {
      clearTimeout(timeout)
      abort.abort()
    }
  }, [id, kind, minutes, before, version, criteria])
  return (
    <section className="panel logs" aria-busy={!result && !failed}>
      <div className="panelhead">
        <h2>이벤트 이력</h2>
        {import.meta.env.MODE === 'render' && <small>SQLite · 임시 저장</small>}
        {import.meta.env.VITE_HOSTED && <small>최근 12,000건 · D1</small>}
        <button
          type="button"
          className="plain"
          onClick={() => {
            snapshot.current = null
            stack([])
            bump((v) => v + 1)
          }}
        >
          <RefreshCw />
          새로고침
        </button>
      </div>
      <div className="queries">
        <select value={id} aria-label="이력 차량" onChange={(e) => change({ vehicle: e.target.value })}>
          <option value="">전체 차량</option>
          {list.map((v) => (
            <option key={v.id}>{v.id}</option>
          ))}
        </select>
        <select value={kind} aria-label="이벤트 유형" onChange={(e) => change({ kind: e.target.value })}>
          <option value="">모든 이벤트</option>
          {Object.entries(kinds).map(([k, n]) => (
            <option value={k} key={k}>
              {n}
            </option>
          ))}
        </select>
        <select value={minutes} aria-label="조회 기간" onChange={(e) => change({ minutes: e.target.value })}>
          <option value="">전체 기간</option>
          <option value="5">최근 5분</option>
          <option value="60">최근 1시간</option>
          <option value="1440">최근 24시간</option>
        </select>
        <small>조회 시점 기준 · 최신순 · 한국 시간{result ? ` · #${result.through}까지` : ''}</small>
      </div>
      {result?.summary && (
        <div className="summary">
          <strong>{id} · 기간 내 전체 신호</strong>
          <span>수신 {result.summary.signals.toLocaleString()}건</span>
          <span>평균 {result.summary.avgSpeed ?? '–'} km/h</span>
          <span>최고 {result.summary.maxSpeed ?? '–'} km/h</span>
          <span>경보 {result.summary.alerts ?? 0}건</span>
        </div>
      )}
      {failed ? (
        <div className="empty" role="alert">
          이력을 불러오지 못했습니다.{' '}
          <button
            className="link"
            type="button"
            onClick={() => {
              snapshot.current = null
              stack([])
              bump((v) => v + 1)
            }}
          >
            다시 조회
          </button>
        </div>
      ) : !result ? (
        <p className="empty">이력을 불러오는 중입니다.</p>
      ) : result.rows.length === 0 ? (
        <p className="empty">
          조건에 맞는 이력이 없습니다.{' '}
          <button
            type="button"
            className="link"
            onClick={() => change({ kind: '', vehicle: '', minutes: '' })}
          >
            조건 초기화
          </button>
        </p>
      ) : (
        <>
          <div className="scroll">
            <table aria-label="SQL 조회 결과">
              <thead>
                <tr>
                  {[
                    '수신 시각',
                    '순번',
                    '차량 번호',
                    '이벤트',
                    '상세 내용',
                    '위치 (X, Y)',
                    '속도',
                    '연료',
                  ].map((n) => (
                    <th key={n}>{n}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row) => {
                  const Icon = icons[row.kind]
                  return (
                    <tr key={row.seq}>
                      <td>
                        {new Date(row.at).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' })}{' '}
                        {time(row.at)}
                      </td>
                      <td>#{row.seq}</td>
                      <td>
                        <button type="button" className="link" onClick={() => choose(row.id)}>
                          {row.id}
                        </button>
                      </td>
                      <td>
                        <span className={`event ${row.kind}`}>
                          <Icon />
                          {kinds[row.kind]}
                        </span>
                      </td>
                      <td>
                        {row.operator
                          ? `${row.reason} · ${row.operator}`
                          : row.previous
                            ? `${states[row.previous]} → ${states[row.state]}${row.reason ? ` · ${row.reason}` : ''}`
                            : row.reason || states[row.state]}
                      </td>
                      <td>
                        <span className="mobileLabel">좌표 </span>
                        {row.x.toFixed(1)}, {row.y.toFixed(1)}
                      </td>
                      <td>{row.speed} km/h</td>
                      <td>
                        <span className="mobileLabel">연료 </span>
                        {row.fuel}%
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="pages">
            <button
              type="button"
              aria-label="이전 페이지"
              disabled={!before}
              onClick={() => {
                stack((p) => p.slice(0, -1))
                window.scrollTo(0, 0)
              }}
            >
              <ChevronLeft />
            </button>
            {pages.length + 1} 페이지
            <button
              type="button"
              aria-label="다음 페이지"
              disabled={!result.more}
              onClick={() => {
                stack((p) => [...p, result.rows[result.rows.length - 1].seq])
                window.scrollTo(0, 0)
              }}
            >
              <ChevronRight />
            </button>
          </div>
        </>
      )}
    </section>
  )
}
