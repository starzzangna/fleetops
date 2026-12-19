import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import {
  count,
  nextVehicle,
  vehicleId,
  type Vehicle,
  type Totals,
  type EventRow,
  type Frame,
  type Kind,
} from '../shared/model.ts'

type Stored = { seq: number; payload: string; kind: Kind }
export const recentSql = `SELECT COUNT(*) AS signals, ROUND(AVG(p.speed),1) AS avgSpeed, MAX(p.speed) AS maxSpeed, SUM(e.kind='alert') AS alerts
 FROM events e JOIN positions p ON p.seq=e.seq WHERE e.id=? AND e.at>=? AND e.seq<=?`
export function openStore(file: string, size: number) {
  const db = new DatabaseSync(file)
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'))
  if (!db.prepare('SELECT 1 FROM meta').get())
    db.prepare('INSERT INTO meta VALUES(?,?)').run(randomUUID(), size)
  const meta = db.prepare('SELECT * FROM meta').get() as { epoch: string; size: number }
  if (size !== meta.size) throw Error('다른 차량 수에는 새 FLEET_DB 경로를 지정하세요.')
  const vehicles = new Map<string, Vehicle>()
  for (const row of db
    .prepare('SELECT payload FROM vehicles JOIN events ON latest=seq ORDER BY vehicles.id')
    .all()) {
    const v = JSON.parse(String(row.payload))
    vehicles.set(v.id, v)
  }
  let last = Number(db.prepare('SELECT COALESCE(MAX(seq),0) AS n FROM events').get()?.n)
  let cursor = Number(db.prepare('SELECT COUNT(*) n FROM positions').get()?.n) % size
  const trend: Totals[] = []
  const insert = db.prepare('INSERT INTO events VALUES(?,?,?,?,?)')
  const update = db.prepare(
    'INSERT INTO vehicles VALUES(?,?) ON CONFLICT(id) DO UPDATE SET latest=excluded.latest',
  )
  const position = db.prepare('INSERT INTO positions VALUES(?,?,?,?,?)')
  const change = db.prepare('INSERT INTO transitions VALUES(?,?,?)')
  const alarm = db.prepare('INSERT INTO alarms(seq,reason) VALUES(?,?)')
  const close = db.prepare('UPDATE alarms SET closed=? WHERE seq=?')
  const ack = db.prepare('INSERT INTO confirmations VALUES(?,?,?)')
  const replay = db.prepare('SELECT seq,kind,payload FROM events WHERE seq>? ORDER BY seq')
  function commit(list: Vehicle[], confirm = false): Frame {
    const events: EventRow[] = []
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const v of list) {
        const prev = vehicles.get(v.id)
        const seq = last + events.length + 1
        const changed = prev && prev.state !== v.state
        const raised = v.state === 'alert' && prev?.state !== 'alert'
        if (raised) v.alarm = seq
        const kind = confirm ? 'ack' : raised ? 'alert' : changed ? 'change' : 'position'
        insert.run(seq, v.id, v.at, kind, JSON.stringify(v))
        update.run(v.id, seq)
        if (confirm) ack.run(v.alarm, seq, '관제 01')
        else position.run(seq, v.x, v.y, v.speed, v.fuel)
        if (changed) {
          change.run(seq, prev.state, v.state)
          if (prev.state === 'alert') close.run(seq, prev.alarm)
        }
        if (raised) alarm.run(seq, v.reason)
        events.push({ vehicle: v, kind, seq })
      }
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
    for (const e of events) vehicles.set(e.vehicle.id, e.vehicle)
    last += events.length
    if (!confirm) {
      trend.push(count([...vehicles.values()]))
      if (trend.length > 30) trend.shift()
    }
    return { type: 'batch', epoch: meta.epoch, last, events, trend: [...trend] }
  }
  function tick(n: number, at = Date.now()) {
    let available = Math.max(4, Math.ceil(size * 0.15)) - count([...vehicles.values()]).alert
    const list = Array.from({ length: Math.min(size, n) }, (_, i) => {
      const index = (cursor + i) % size
      const previous = vehicles.get(vehicleId(index))
      const v = nextVehicle(index, at, previous, available > 0)
      if (v.state === 'alert' && previous?.state !== 'alert') available--
      return v
    })
    const frame = commit(list)
    cursor = (cursor + list.length) % size
    return frame
  }
  if (last) trend.push(count([...vehicles.values()]))
  if (!last) {
    const now = Date.now()
    for (let i = Math.min(30, Math.ceil(3600 / size)) - 1; i >= 0; i--) tick(size, now - i * 4000)
  }
  function sync(epoch: string, after: number): Frame {
    if (
      epoch !== meta.epoch ||
      !Number.isSafeInteger(after) ||
      after < 0 ||
      after > last ||
      last - after > 2000
    ) {
      return { type: 'snapshot', epoch: meta.epoch, last, vehicles: [...vehicles.values()], trend }
    }
    const events = (replay.all(after) as Stored[]).map((e) => ({
      seq: e.seq,
      kind: e.kind,
      vehicle: JSON.parse(e.payload),
    }))
    return { type: 'replay', epoch, last, events, trend }
  }
  function confirm(id: string, number: number) {
    const v = vehicles.get(id)
    if (!v || !number || v.alarm !== number || v.acknowledged) return null
    return commit([{ ...v, at: Date.now(), acknowledged: true }], true)
  }
  function history(id: string, kind: string, since: number, before: number, through = last) {
    const where = ['e.seq<?', 'e.at>=?']
    const params: (string | number)[] = [Math.min(before, through + 1), since]
    if (id) {
      where.push('e.id=?')
      params.push(id)
    }
    if (kind) {
      where.push('e.kind=?')
      params.push(kind)
    }

    const rows = db
      .prepare(`SELECT e.seq,e.id,e.at,e.kind,
 COALESCE(p.x,json_extract(payload,'$.x')) x,COALESCE(p.y,json_extract(payload,'$.y')) y,
 COALESCE(p.speed,json_extract(payload,'$.speed')) speed,COALESCE(p.fuel,json_extract(payload,'$.fuel')) fuel,
 json_extract(payload,'$.reason') reason,json_extract(payload,'$.state') state,t.previous,c.operator
 FROM events e LEFT JOIN positions p ON p.seq=e.seq
 LEFT JOIN transitions t ON t.seq=e.seq LEFT JOIN confirmations c ON c.seq=e.seq
 WHERE ${where.join(' AND ')} ORDER BY e.seq DESC LIMIT 31`)
      .all(...params)
    const summary = id ? db.prepare(recentSql).get(id, since, through) : undefined
    return { rows: rows.slice(0, 30), more: rows.length > 30, summary, through, since }
  }
  return {
    db,
    tick,
    vehicles,
    confirm,
    sync,
    history,
    get last() {
      return last
    },
    epoch: meta.epoch,
  }
}
