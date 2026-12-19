import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { type DB, confirm, history, stream } from '../server/cloud.ts'
import { empty, merge } from '../shared/stream.ts'

function adapter() {
  const db = new DatabaseSync(':memory:')
  db.exec(readFileSync('drizzle/0000_fleet.sql', 'utf8'))
  const api = {
    prepare(sql: string) {
      const stmt = db.prepare(sql)
      let args: (string | number)[] = []
      return {
        bind(...x: (string | number)[]) {
          args = x
          return this
        },
        async first() {
          return stmt.get(...args) ?? null
        },
        async all() {
          return { results: stmt.all(...args) }
        },
        apply() {
          return { meta: stmt.run(...args) }
        },
        async run() {
          return this.apply()
        },
      }
    },
    async batch(items: { apply: () => unknown }[]) {
      db.exec('BEGIN')
      try {
        const result = items.map((s) => s.apply())
        db.exec('COMMIT')
        return result
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
  }
  return api as unknown as DB
}
test('공개 SQL 어댑터 · 동시 갱신, 재생, 확인 중복과 집계', async () => {
  const db = adapter()
  const now = Date.now()
  const s = empty()
  const [a, b] = await Promise.all([stream(db, '', 0, true, now), stream(db, '', 0, true, now)])
  assert.deepEqual(a, b)
  merge(s, a)
  assert.equal(s.vehicles.size, 24)
  const [x, y] = await Promise.all([
    stream(db, s.epoch, s.last, true, now + 5000),
    stream(db, s.epoch, s.last, true, now + 5000),
  ])
  assert.deepEqual(x, y)
  assert.ok(merge(s, x))
  assert.equal(s.replayed, 30)
  const v = s.vehicles.get('FL-1003')
  assert.ok(v?.alarm)
  const q = new URLSearchParams({ id: v.id, alarm: String(v.alarm), epoch: s.epoch })
  const responses = await Promise.all([confirm(db, q), confirm(db, q)])
  assert.equal(responses.filter(Boolean).length, 1)
  assert.ok(merge(s, await stream(db, s.epoch, s.last, false, now + 5000)))
  assert.ok(s.vehicles.get(v.id)?.acknowledged)
  q.set('kind', 'ack')
  const result = await history(db, q)
  assert.equal(result?.rows.length, 1)
  assert.ok(result?.summary)
  assert.equal(await history(db, new URLSearchParams('kind=bad')), null)
  assert.ok(merge(s, await stream(db, s.epoch, s.last, false, now + 10000)))
  assert.equal(s.vehicles.get(v.id)?.state, 'drive')
})
test('공개 SQL 어댑터 · 빈 시간 상한과 이력 커서', async () => {
  const db = adapter()
  const a = await stream(db, '', 0, true, 100000)
  const b = await stream(db, a.epoch, a.last, true, 160000)
  assert.equal(b.last - a.last, 360)
  const c = await stream(db, a.epoch, b.last, true, 240000)
  assert.equal(c.last - b.last, 24)
  const h = await history(db, new URLSearchParams())
  assert.equal(h?.rows.length, 30)
  const next = await history(db, new URLSearchParams({ before: String(c.last - 29) }))
  assert.ok(next)
  assert.equal((next.rows[0] as { seq: number }).seq, c.last - 30)
})
