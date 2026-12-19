import { createRoot } from 'react-dom/client'
import { useState, useEffect, useRef, useLayoutEffect } from 'react'
import { Button, Dialog } from '@forma-ui/react'
import {
  Truck,
  Navigation,
  CirclePause,
  TriangleAlert,
  Search,
  ChevronRight,
  Map as MapIcon,
  Table2,
  X,
  Fuel,
  Activity,
  Gauge,
  Radio,
  ArrowLeft,
  Check,
  History as HistoryIcon,
  Route,
  ArrowRight,
  ListFilter,
  WifiOff,
  BellRing,
  Clock3,
} from 'lucide-react'
import { states, count, type Vehicle, type Totals } from '../shared/model'
import { FleetMap } from './Map'
import { History, time } from './History'
import { useFleet } from './useFleet'
import '@forma-ui/react/styles.css'
import './style.css'

const cards = [
  { id: 'all', name: '전체 차량', icon: Truck },
  { id: 'drive', name: '운행 중', icon: Navigation },
  { id: 'idle', name: '대기 중', icon: CirclePause },
  { id: 'alert', name: '경보 차량', icon: TriangleAlert },
] as const
function Spark({ trend, field }: { trend: Totals[]; field: keyof Totals }) {
  const values = trend.map((t) => t[field])
  if (values.length < 2) return null
  const min = Math.min(...values),
    max = Math.max(...values)
  const points = values.map((v, i) => [
    (i * 118) / (values.length - 1),
    max === min ? 23 : 37 - (30 * (v - min)) / (max - min),
  ])
  let path = `M${points[0].join(' ')}`
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i],
      [px, py] = points[i - 1],
      mx = (px + x) / 2
    path += ` C${mx} ${py},${mx} ${y},${x} ${y}`
  }
  return (
    <svg className="spark" viewBox="-2 0 127 47" aria-hidden="true">
      <defs>
        <linearGradient id={field} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".22" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${path} V47 H0 Z`} fill={`url(#${field})`} />
      <path d={path} stroke="currentColor" strokeWidth="2.4" fill="none" />
      <circle cx="118" cy={points.at(-1)?.[1]} r="3.1" fill="currentColor" />
    </svg>
  )
}
function Status({ v }: { v: Vehicle }) {
  return (
    <span data-state={v.state} className="badge">
      <i />
      {v.acknowledged ? '확인됨' : states[v.state]}
    </span>
  )
}
function Detail({
  v,
  close,
  history,
  epoch,
  live,
}: {
  v: Vehicle
  close: () => void
  history: () => void
  epoch: string
  live: boolean
}) {
  const [msg, message] = useState('')
  const [busy, setBusy] = useState(false)
  async function confirm() {
    setBusy(true)
    try {
      const r = await fetch(
        `/api/confirm?${new URLSearchParams({ id: v.id, alarm: String(v.alarm), epoch })}`,
        { method: 'POST', headers: { 'x-fleet': 'confirm' }, signal: AbortSignal.timeout(8000) },
      )
      if (!r.ok && r.status !== 409) throw Error()
      message(r.ok ? '확인 기록을 저장했습니다.' : '이미 처리된 경보입니다. 이력을 확인하세요.')
    } catch {
      message('저장 결과를 확인할 수 없습니다. 이력 조회 후 다시 시도하세요.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="panel detail">
      <div className="panelhead">
        <button type="button" className="plain" onClick={close}>
          <ArrowLeft />
          차량 목록
        </button>
        <button type="button" onClick={close} aria-label="상세 닫기">
          <X />
        </button>
      </div>
      <div className="inside">
        <div className="row">
          <h2>{v.id}</h2>
          <Status v={v} />
        </div>
        <p className="muted">
          {v.area} · {v.from} → {v.to}
        </p>
        {v.reason && (
          <div className="warning">
            <strong>
              <TriangleAlert /> {v.reason}
            </strong>
            <p>
              {v.reason === '연료 부족'
                ? '연료가 10% 미만입니다. 가까운 주유소를 안내하세요.'
                : '시속 80km를 초과했습니다. 감속을 안내하세요.'}
            </p>
            {v.acknowledged ? (
              <span>확인 완료 · 다음 신호 대기 중</span>
            ) : (
              <Button loading={busy} disabled={!live} onClick={confirm}>
                <Check />
                경보 확인
              </Button>
            )}
          </div>
        )}
        <p role="status">{msg}</p>
        <dl>
          {[
            [Gauge, '현재 속도', `${v.speed} km/h`],
            [Fuel, '연료 잔량', `${v.fuel}%`],
            [Route, '누적 거리', `${v.distance.toFixed(1)} km`],
            [MapIcon, '가상 좌표', `${v.x.toFixed(1)}, ${v.y.toFixed(1)}`],
            [Clock3, '최종 수신', time(v.at)],
          ].map(([Icon, label, value]) => (
            <div key={String(label)}>
              <dt>
                <Icon />
                {String(label)}
              </dt>
              <dd>{String(value)}</dd>
            </div>
          ))}
        </dl>
        <Button variant="outline" onClick={history}>
          <HistoryIcon />이 차량의 이력 보기
        </Button>
      </div>
    </section>
  )
}
function App() {
  const f = useFleet()
  const [query, setQuery] = useState(location.search)
  const [diag, show] = useState(false)
  const [limit, more] = useState(40)
  const params = new URLSearchParams(query)
  const q = params.get('q') || ''
  const filter = cards.find((c) => c.id === params.get('state'))?.id || 'all'
  const history = params.get('tab') === 'history'
  const table = params.get('view') === 'table'
  const selected = params.get('id') || ''
  const detailRef = useRef<HTMLFieldSetElement>(null)
  const previous = useRef<HTMLElement | null>(null)
  const previousId = useRef(selected)
  const listRef = useRef<HTMLDivElement>(null)
  const returnLimit = useRef(40)
  useEffect(() => {
    const pop = () => setQuery(location.search)
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [])
  function change(p: Record<string, string>, replace = false) {
    const url = new URL(location.href)
    for (const [k, v] of Object.entries(p))
      if (v) url.searchParams.set(k, v)
      else url.searchParams.delete(k)
    if (url.search === location.search) return
    if (replace) window.history.replaceState(null, '', url)
    else window.history.pushState(null, '', url)
    setQuery(url.search)
    more(40)
  }
  function choose(id: string) {
    previousId.current = id
    returnLimit.current = limit
    previous.current = document.activeElement as HTMLElement
    change({ id, tab: '', ...(history || !filtered.some((v) => v.id === id) ? { q: '', state: '' } : {}) })
  }
  const detailId = !history && f.list.some((v) => v.id === selected) ? selected : ''
  useLayoutEffect(() => {
    if (!detailId) return
    detailRef.current?.focus({ preventScroll: true })
    detailRef.current?.scrollIntoView({ block: 'nearest' })
  }, [detailId])
  function close() {
    change({ id: '' })
    more(returnLimit.current)
  }
  const wasSelected = useRef(false)
  useLayoutEffect(() => {
    const restore = wasSelected.current && !detailId && !history
    wasSelected.current = Boolean(detailId)
    if (!restore) return
    const el = previous.current
    if (el?.isConnected && el !== document.body) el.focus()
    else
      (
        Array.from(listRef.current?.querySelectorAll('button') ?? []).find((el) =>
          el.textContent?.includes(previousId.current),
        ) ?? document.getElementById('search')
      )?.focus()
  }, [detailId, history])
  const total = count(f.list)
  const filtered = f.list.filter(
    (v) =>
      (filter === 'all' || v.state === filter) &&
      [v.id, v.area, v.from, v.to].some((s) => s.toLowerCase().includes(q.trim().toLowerCase())),
  )
  const focus = f.list.find((v) => v.id === selected)
  const visible = filtered.slice(0, limit)
  const markers = filtered.slice(0, 80)
  if (focus && !markers.includes(focus)) markers.push(focus)
  const alerts = f.list.filter((v) => v.state === 'alert' && !v.acknowledged)
  const reset = () => change({ state: '', q: '', id: '' })
  const empty = (
    <div className="empty">
      <Search />
      일치하는 차량이 없습니다.
      <button type="button" className="link" onClick={reset}>
        필터 초기화
      </button>
    </div>
  )
  function historyFor(id: string, kind = '') {
    change({ tab: 'history', vehicle: id, kind, minutes: '', id: '' })
    window.scrollTo(0, 0)
  }
  const loadMore = visible.length < filtered.length && (
    <button type="button" className="more" onClick={() => more((n) => n + 40)}>
      차량 더 보기
    </button>
  )
  return (
    <>
      <a href="#main" className="skip">
        본문 바로가기
      </a>
      <header>
        <div className="bar">
          <div className="logo">
            <svg viewBox="0 0 36 36" aria-hidden="true">
              <path d="M2 29 15 5H33L28 13H19L10 29Z" fill="#4ce2c1" />
              <path d="M14 29 21 17H31L26 25H22L20 29Z" fill="white" />
            </svg>
            FleetOps
          </div>
          <nav aria-label="주 메뉴">
            <button
              type="button"
              aria-current={!history ? 'page' : undefined}
              onClick={() => change({ tab: '' })}
            >
              <Activity />
              실시간 관제
            </button>
            <button
              type="button"
              aria-current={history ? 'page' : undefined}
              onClick={() => change({ tab: 'history', id: '' })}
            >
              <HistoryIcon />
              운행 이력
            </button>
          </nav>
          <button
            type="button"
            className={`live ${!f.live ? 'off' : ''}`}
            onClick={() => show(true)}
            aria-label={`연결 진단 · ${f.status}`}
          >
            <i />
            {f.status}
            <ChevronRight />
          </button>
          <span className="separator" />
          <span className="avatar">관제</span>
          <strong className="team">서울 센터</strong>
        </div>
      </header>
      <main id="main">
        <div className="title">
          <h1>{history ? '운행 이력' : '실시간 차량 관제'}</h1>
          <span className="demo">시뮬레이션</span>
          {f.at > 0 && (
            <span className="stamp">
              <Clock3 />
              최종 수신 <time>{time(f.at)}</time>
            </span>
          )}
        </div>
        <div role="status">{f.notice && <div className="notice">{f.notice}</div>}</div>
        {!f.live && (
          <div className="notice offline" role="status">
            <WifiOff />
            {f.status} · {f.at ? '마지막 수신 데이터를 표시합니다.' : '차량 신호를 기다립니다.'}
            <button type="button" className="link" onClick={() => f.control(false)}>
              다시 연결
            </button>
          </div>
        )}
        {!f.list.length ? (
          <section className="panel empty">차량 정보를 불러오는 중입니다.</section>
        ) : history ? (
          <History key={f.epoch} list={f.list} params={params} change={change} choose={choose} />
        ) : (
          <>
            <section aria-label="차량 현황 필터" className="stats">
              {cards.map(({ id, name, icon: Icon }) => (
                <button
                  type="button"
                  key={id}
                  data-state={id}
                  aria-pressed={filter === id}
                  onClick={() => change({ state: id === 'all' || id === filter ? '' : id, id: '', q: '' })}
                >
                  <span className="stathead">
                    <span className="statIcon">
                      <Icon />
                    </span>
                    {name}
                  </span>
                  <span className="number">
                    {total[id].toLocaleString()}
                    <small>대</small>
                  </span>
                  <Spark trend={f.trend} field={id} />
                </button>
              ))}
            </section>
            <div className="layout">
              <section className="panel fleet">
                <div className="panelhead">
                  <h2>차량 위치</h2>
                  <span className="count">{filtered.length}대</span>
                  <div className="switch">
                    <button type="button" aria-pressed={!table} onClick={() => change({ view: '' })}>
                      <MapIcon />
                      지도
                    </button>
                    <button type="button" aria-pressed={table} onClick={() => change({ view: 'table' })}>
                      <Table2 />표 보기
                    </button>
                  </div>
                </div>
                {!table ? (
                  <>
                    <FleetMap selected={focus?.id || ''} list={markers} choose={choose} />
                    <div className="legend">
                      {Object.entries(states).map(([s, label]) => (
                        <span data-state={s} key={s}>
                          <i />
                          {label}
                        </span>
                      ))}
                      <small>{filtered.length > 80 ? '첫 80대와 선택 차량 표시' : '서울특별시'}</small>
                    </div>
                  </>
                ) : (
                  <div className="scroll tablewrap">
                    {!visible.length ? (
                      empty
                    ) : (
                      <>
                        <table aria-label="차량 위치 표">
                          <thead>
                            <tr>
                              {['차량 번호', '상태', '현재 위치', '좌표 (X, Y)', '속도', '연료'].map((t) => (
                                <th key={t}>{t}</th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {visible.map((v) => (
                              <tr key={v.id}>
                                <td>
                                  <button type="button" className="link" onClick={() => choose(v.id)}>
                                    {v.id}
                                  </button>
                                </td>
                                <td>
                                  <Status v={v} />
                                </td>
                                <td>{v.area}</td>
                                <td>
                                  {v.x.toFixed(1)}, {v.y.toFixed(1)}
                                </td>
                                <td>{v.speed} km/h</td>
                                <td>{v.fuel}%</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {loadMore}
                      </>
                    )}
                  </div>
                )}
              </section>
              <fieldset
                className="aside"
                aria-label={focus ? `${focus.id} 차량 상세` : '차량 검색 및 선택'}
                ref={detailRef}
                tabIndex={-1}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && focus) close()
                }}
              >
                {focus ? (
                  <Detail
                    key={f.epoch + focus.id}
                    v={focus}
                    live={f.live}
                    epoch={f.epoch}
                    close={close}
                    history={() => historyFor(focus.id)}
                  />
                ) : (
                  <section className="panel directory">
                    <div className="panelhead">
                      <h2>차량 목록</h2>
                      <span className="count">{filtered.length}</span>
                      <label className="filter">
                        <ListFilter />
                        <select
                          value={filter}
                          aria-label="상태 필터"
                          onChange={(e) => change({ state: e.target.value, id: '' })}
                        >
                          {cards.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.id === 'all' ? '전체 상태' : c.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <label className="search">
                      <Search />
                      <input
                        id="search"
                        type="search"
                        aria-label="차량 번호 또는 지역 검색"
                        placeholder="차량 번호 또는 지역 검색"
                        value={q}
                        onChange={(e) => change({ q: e.target.value, id: '' }, true)}
                      />
                    </label>
                    <div className="vehicles" ref={listRef}>
                      {visible.length === 0
                        ? empty
                        : visible.map((v) => (
                            <button type="button" className="vehicle" key={v.id} onClick={() => choose(v.id)}>
                              <span className="truck">
                                <Truck />
                              </span>
                              <span className="info">
                                <b>{v.id}</b>
                                <small>
                                  {v.area} · {v.speed} km/h
                                </small>
                              </span>
                              <Status v={v} />
                              <ChevronRight />
                            </button>
                          ))}
                      {loadMore}
                    </div>
                  </section>
                )}
              </fieldset>
            </div>
            {focus && !filtered.includes(focus) && (
              <div className="notice">
                상태가 바뀌어 선택 차량만 필터와 함께 표시합니다.
                <button type="button" className="link" onClick={close}>
                  선택 해제
                </button>
              </div>
            )}
            {selected && !focus && (
              <div className="notice" role="status">
                선택한 차량이 현재 조건에 없습니다.{' '}
                <button type="button" className="link" onClick={reset}>
                  전체 차량 보기
                </button>
              </div>
            )}
            <section className="panel alarmPanel">
              <div className="panelhead">
                <BellRing />
                <h2>미확인 경보</h2>
                <span className="count">{alerts.length}</span>
                <button type="button" className="plain" onClick={() => historyFor('', 'ack')}>
                  확인 이력
                  <ArrowRight />
                </button>
              </div>
              <div className="alarms">
                {alerts.length === 0 ? (
                  <p className="muted">미확인 경보가 없습니다.</p>
                ) : (
                  alerts.slice(0, 6).map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => {
                        choose(v.id)
                      }}
                    >
                      <TriangleAlert />
                      <span>
                        <b>{v.id}</b> · {v.reason}
                        <small>
                          {v.area} · {v.reason === '연료 부족' ? `${v.fuel}%` : `${v.speed} km/h`}
                        </small>
                      </span>
                      <ChevronRight />
                    </button>
                  ))
                )}
              </div>
              {alerts.length > 6 && (
                <button
                  className="more"
                  type="button"
                  onClick={() => {
                    change({ state: 'alert', q: '', id: '' })
                    window.scrollTo(0, 0)
                  }}
                >
                  경보 차량 전체 보기
                </button>
              )}
            </section>
          </>
        )}
        <footer>
          {import.meta.env.MODE === 'render'
            ? '모든 방문자가 가상 차량을 공유합니다. 서버 절전·재시작 시 이력이 초기화됩니다.'
            : import.meta.env.VITE_HOSTED
              ? '공용 가상 차량 · 경보 확인은 모든 방문자에게 반영됩니다.'
              : '가상 차량 데이터 · 실제 GPS 및 배차 시스템과 연결되지 않습니다.'}
          <button className="plain" type="button" onClick={() => show(true)}>
            <Radio />
            연결 진단
          </button>
        </footer>
      </main>
      <Dialog open={diag} title="연결 진단" onOpenChange={show}>
        <p>
          {import.meta.env.VITE_HOSTED
            ? '공개 데모는 WSS로 신호를 받습니다. 모든 탭이 끊기면 재접속 시 최대 60초의 신호를 생성합니다. 긴 공백은 최근 4초부터 재개합니다.'
            : '이 탭의 연결을 중단해도 서버는 최대 2분간 신호를 기록합니다. 다른 탭이 연결돼 있으면 계속 기록합니다.'}
        </p>
        <dl>
          {[
            ['연결 상태', f.status],
            ['통신 방식', location.protocol === 'https:' ? 'WebSocket · WSS' : 'WebSocket · WS'],
            ['마지막 순번', `#${f.last}`],
            ['중복 / 역순', `${f.duplicate} / ${f.old}`],
            ['순번 누락 감지', `${f.gaps}회`],
            ['누적 재생', `${f.replayed}건`],
          ].map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <Button
          onClick={() => {
            f.control(f.live)
            show(false)
          }}
        >
          {f.live ? '연결 중단' : '다시 연결'}
        </Button>
      </Dialog>
    </>
  )
}
createRoot(document.getElementById('root') as HTMLElement).render(<App />)
