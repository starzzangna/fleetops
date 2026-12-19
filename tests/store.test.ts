import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openStore } from '../server/store.ts'
import { empty, merge } from '../shared/stream.ts'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('동일 순번, 역순, 누락 구분 후 마지막 연속 순번부터 재생', () => {
  const db = openStore(':memory:', 24)
  const s = empty()
  merge(s, db.sync('', 0))
  const base = s.last
  const f = db.tick(6)
  if (f.type !== 'batch') throw Error()
  const [a, b, c] = f.events
  assert.equal(merge(s, { ...f, events: [a, b, b, a, f.events[4]] }), false)
  assert.deepEqual([s.last, s.duplicate, s.old, s.gaps], [base + 2, 1, 1, 1])
  assert.notDeepEqual(s.vehicles.get(c.vehicle.id), c.vehicle)
  assert.ok(merge(s, db.sync(s.epoch, s.last)))
  assert.equal(s.replayed, 4)
  assert.deepEqual(s.vehicles, db.vehicles)
  assert.equal(db.sync(s.epoch, s.last + 1).type, 'snapshot')
  assert.equal(db.sync('stale', 0).type, 'snapshot')
  for (let i = 0; i < 85; i++) db.tick(24)
  assert.equal(db.sync(s.epoch, s.last).type, 'snapshot')
  db.db.close()
})
test('위치 기록과 경보 확인의 분리, 확인 중복 방지, 다음 신호에서 정상화', () => {
  const d = openStore(':memory:', 24)
  const id = 'FL-1003'
  const v = d.vehicles.get(id)
  assert.ok(v?.alarm)
  assert.equal(d.confirm(id, v.alarm + 1), null)
  assert.ok(d.confirm(id, v.alarm))
  assert.equal(d.confirm(id, v.alarm), null)
  assert.equal(d.vehicles.get(id)?.state, 'alert')
  assert.equal(d.history(id, 'ack', 0, 99999).rows.length, 1)
  assert.equal(d.history(id, 'ack', 0, 99999).summary?.signals, 30)
  d.tick(24)
  assert.equal(d.vehicles.get(id)?.state, 'drive')
  assert.equal(d.history(id, 'change', 0, 99999).rows[0].previous, 'alert')
  assert.equal(d.confirm(id, v.alarm), null)
  assert.equal(d.db.prepare('SELECT count(*) AS c FROM alarms WHERE closed IS NOT NULL').get()?.c, 1)
  assert.deepEqual(d.db.prepare('pragma foreign_key_check').all(), [])
  d.db.close()
})
test('쓰기 실패 시 전체 배치와 메모리 상태 롤백', () => {
  const d = openStore(':memory:', 24)
  const n = d.last,
    list = [...d.vehicles.values()]
  d.db.exec(
    "CREATE TRIGGER fail BEFORE INSERT ON events WHEN NEW.id='FL-1002' BEGIN SELECT RAISE(ABORT,'test'); END",
  )
  assert.throws(() => d.tick(6))
  assert.equal(d.db.prepare('SELECT MAX(seq) n FROM events').get()?.n, n)
  assert.deepEqual([...d.vehicles.values()], list)
  d.db.exec('DROP TRIGGER fail')
  d.tick(6)
  assert.equal(d.last, n + 6)
  d.db.close()
})
test('동시 삽입 중 커서 페이지의 중복 방지, 시간 조건 및 바인딩', () => {
  const d = openStore(':memory:', 24)
  const page = d.history('', '', 0, 99999)
  assert.equal(page.more, true)
  const initial = d.history('FL-1001', '', 0, 99999)
  d.tick(6)
  assert.deepEqual(d.history('FL-1001', '', 0, 99999, initial.through), initial)
  assert.equal(d.history('FL-1001', '', 0, 99999).summary?.signals, 31)
  const last = Number(page.rows[29].seq)
  assert.equal(d.history('', '', 0, last).rows[0].seq, last - 1)
  assert.equal(d.history('FL-1001', '', Date.now() + 10000, last).rows.length, 0)
  assert.equal(d.history("' OR 1=1 --", '', 0, last).rows.length, 0)
  d.db.close()
})
test('DB를 닫았다가 열어도 마지막 순번, 확인과 위치 보존', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fleetops-'))
  const file = join(dir, 'test.sqlite')
  const d = openStore(file, 24)
  const v = d.vehicles.get('FL-1003')
  assert.ok(v)
  d.confirm(v.id, v.alarm)
  d.db.close()
  const restored = openStore(file, 24)
  assert.equal(restored.epoch, d.epoch)
  assert.deepEqual(restored.vehicles, d.vehicles)
  assert.equal(restored.last, d.last)
  restored.db.close()
  rmSync(dir, { recursive: true })
})
