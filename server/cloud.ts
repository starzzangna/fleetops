import {
  count,
  kinds,
  nextVehicle,
  points,
  vehicleId,
  type Vehicle,
  type EventRow,
  type Frame,
  type Totals,
} from '../shared/model.ts'

type Statement = {
  bind(...values: (number | string)[]): Statement
  first<T>(): Promise<T | null>
  all<T>(): Promise<{ results: T[] }>
  run(): Promise<unknown>
}
export type DB = {
  prepare(sql: string): Statement
  batch(q: Statement[]): Promise<{ meta: { changes: number } }[]>
}
type State = { epoch: string; last: number; at: number; cursor: number; vehicles: Vehicle[]; trend: Totals[] }
type Signal = EventRow & { previous: string | null }
type Stored = { seq: number; kind: EventRow['kind']; vehicle: string }

const retention = 12000
const maxIdle = 60000
const epochSql = 'SELECT payload FROM fleet WHERE singleton=1'
const read = async (db: DB) => {
  const row = await db.prepare(epochSql).first<{ payload: string }>()
  if (!row) throw Error('상태 없음')
  return JSON.parse(row.payload) as State
}
function sample(s: State, at: number, n: number, out: Signal[]) {
  let available = 4 - count(s.vehicles).alert
  for (let i = 0; i < n; i++) {
    const index = s.cursor++ % points.length
    const prev = s.vehicles[index]
    const v = nextVehicle(index, at, prev, available > 0)
    const seq = ++s.last
    const raised = v.state === 'alert' && prev?.state !== 'alert'
    if (raised) {
      v.alarm = seq
      available--
    }
    const previous = prev && v.state !== prev.state ? prev.state : null
    s.vehicles[index] = v
    out.push({ seq, vehicle: v, previous, kind: raised ? 'alert' : previous ? 'change' : 'position' })
  }
  s.at = at
  s.trend.push(count(s.vehicles))
  if (s.trend.length > 30) s.trend.shift()
}
// D1 batch 안에서 로그와 최신 상태가 같은 이전 순번을 확인해야만 갱신됩니다.
async function save(db: DB, s: State, base: number, rows: Signal[]) {
  const batch: Statement[] = []
  for (let i = 0; i < rows.length; i += 60) {
    batch.push(
      db
        .prepare(`INSERT INTO signals(seq,id,at,kind,alarm,previous,vehicle)
 SELECT value->>'$.seq',value->>'$.vehicle.id',value->>'$.vehicle.at',value->>'$.kind',
 value->>'$.vehicle.alarm',value->>'$.previous',value->'$.vehicle'
 FROM json_each(?) WHERE EXISTS(SELECT 1 FROM fleet WHERE singleton=1 AND revision=? AND epoch=?)`)
        .bind(JSON.stringify(rows.slice(i, i + 60)), base, s.epoch),
    )
  }
  if (s.last > retention && Math.floor(base / 120) !== Math.floor(s.last / 120)) {
    batch.push(
      db
        .prepare(
          'DELETE FROM signals WHERE seq<=? AND EXISTS(SELECT 1 FROM fleet WHERE singleton=1 AND revision=? AND epoch=?)',
        )
        .bind(s.last - retention, base, s.epoch),
    )
  }
  batch.push(
    db
      .prepare('UPDATE fleet SET revision=?,payload=? WHERE singleton=1 AND revision=? AND epoch=?')
      .bind(s.last, JSON.stringify(s), base, s.epoch),
  )
  const result = await db.batch(batch)
  return result.at(-1)?.meta.changes === 1
}
async function advance(db: DB, now: number) {
  const current = await db.prepare(epochSql).first<{ payload: string }>()
  const at = Math.floor(now / 1000) * 1000
  if (!current) {
    const s: State = {
      epoch: crypto.randomUUID(),
      last: 0,
      at: at - 16000,
      cursor: 0,
      vehicles: [],
      trend: [],
    }
    await db.prepare('INSERT OR IGNORE INTO fleet VALUES(1,?,0,?)').bind(s.epoch, JSON.stringify(s)).run()
  }
  const s: State = current ? JSON.parse(current.payload) : await read(db)
  if (s.last && s.at >= at) return s
  const rows: Signal[] = []
  const base = s.last
  if (!base) sample(s, at - 15000, 24, rows)
  if (at - s.at > maxIdle) s.at = at - 4000
  while (s.at < at) sample(s, s.at + 1000, 6, rows)
  return (await save(db, s, base, rows)) ? s : read(db)
}
export async function stream(
  db: DB,
  epoch: string,
  after: number,
  initial: boolean,
  now = Date.now(),
): Promise<Frame> {
  const s = await advance(db, now)
  const { last, trend } = s
  const snapshot: Frame = { type: 'snapshot', epoch: s.epoch, last, trend, vehicles: s.vehicles }
  if (epoch !== s.epoch || !Number.isSafeInteger(after) || after < 0 || after > last || last - after > 2000)
    return snapshot
  const events: EventRow[] = []
  if (after < last) {
    const { results } = await db
      .prepare('SELECT seq,kind,vehicle FROM signals WHERE seq>? AND seq<=? ORDER BY seq')
      .bind(after, last)
      .all<Stored>()
    if (results.length !== last - after) return snapshot
    for (const r of results) events.push({ seq: r.seq, kind: r.kind, vehicle: JSON.parse(r.vehicle) })
  }
  return { type: initial ? 'replay' : 'batch', epoch, last, trend, events }
}
export async function confirm(db: DB, q: URLSearchParams) {
  for (let i = 0; i < 4; i++) {
    const s = await read(db)
    const v = s.vehicles.find((v) => v.id === q.get('id'))
    if (q.get('epoch') !== s.epoch || !v || !v.alarm || v.acknowledged || v.alarm !== Number(q.get('alarm')))
      return null
    const base = s.last
    v.acknowledged = true
    v.at = Date.now()
    if (await save(db, s, base, [{ seq: ++s.last, kind: 'ack', vehicle: v, previous: null }])) return s.last
  }
  throw Error('동시 수정 재시도 초과')
}
export async function history(db: DB, q: URLSearchParams) {
  const current = await db
    .prepare('SELECT revision FROM fleet WHERE singleton=1')
    .first<{ revision: number }>()
  const id = q.get('id') || '',
    kind = q.get('kind') || '',
    minutes = Number(q.get('minutes') || 0)
  const through = Number(q.get('through') || current?.revision || 0)
  const since = Number(q.get('since') || (minutes ? Date.now() - minutes * 60000 : 0))
  const before = Number(q.get('before') || Number.MAX_SAFE_INTEGER)
  if (
    (id && !points.some((_, i) => vehicleId(i) === id)) ||
    (kind && !Object.hasOwn(kinds, kind)) ||
    ![0, 5, 60, 1440].includes(minutes) ||
    ![since, through, before].every((x) => Number.isSafeInteger(x) && x >= 0) ||
    before < 1 ||
    through > (current?.revision || 0)
  )
    return null
  const where = ['seq<=?', 'at>=?', 'seq>?']
  const args: (number | string)[] = [through, since, through - retention]
  if (id) {
    where.push('id=?')
    args.push(id)
  }
  const condition = where.join(' AND ')
  const summary = id
    ? await db
        .prepare(
          `SELECT COUNT(*) signals,ROUND(AVG(vehicle->>'$.speed'),1) avgSpeed,MAX(vehicle->>'$.speed') maxSpeed,SUM(kind='alert') alerts FROM signals WHERE ${condition} AND kind<>'ack'`,
        )
        .bind(...args)
        .first()
    : undefined
  const { results } = await db
    .prepare(`SELECT seq,id,at,kind,previous,CASE WHEN kind='ack' THEN '관제 01' END operator,
 vehicle->>'$.reason' reason,vehicle->>'$.state' state,vehicle->>'$.speed' speed,vehicle->>'$.fuel' fuel,vehicle->>'$.x' x,vehicle->>'$.y' y
 FROM signals WHERE ${condition} AND seq<? ${kind ? 'AND kind=?' : ''} ORDER BY seq DESC LIMIT 31`)
    .bind(...args, before, ...(kind ? [kind] : []))
    .all()
  return { rows: results.slice(0, 30), more: results.length > 30, summary, through, since }
}
