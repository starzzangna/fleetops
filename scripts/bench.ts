import { openStore, recentSql } from '../server/store.ts'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
const store = openStore(':memory:', 1000)
const { db } = store
const start = Date.now()
// 1,000대에서 각 120건, 초기 예시를 포함해 총 12만 건을 만듭니다.
for (let i = 0; store.last < 120000; i++) store.tick(1000, start + i * 5000)
db.exec('DROP INDEX by_vehicle_period; DROP INDEX by_vehicle_seq; ANALYZE')
function run() {
  const params = ['FL-1032', start + 300000, store.last] as const
  const query = db.prepare(recentSql)
  const plan = db
    .prepare(`EXPLAIN QUERY PLAN ${recentSql}`)
    .all(...params)
    .map((r) => r.detail)
  const result = query.get(...params)
  for (let n = 0; n < 5; n++) query.get(...params)
  const ms = []
  for (let n = 0; n < 51; n++) {
    const t = performance.now()
    query.get(...params)
    ms.push(+(performance.now() - t).toFixed(4))
  }
  const sorted = [...ms].sort((a, b) => a - b)
  return { plan, result, median: sorted[25], p95: sorted[48], ms }
}
const before = run()
db.exec(
  'CREATE INDEX by_vehicle_period ON events(id,at DESC,seq DESC,kind); CREATE INDEX by_vehicle_seq ON events(id,seq DESC); ANALYZE',
)
const after = run()
assert.deepEqual(before.result, after.result)
assert.match(after.plan.join(' '), /SEARCH e USING (?:COVERING )?INDEX by_vehicle_period/)
const info = {
  node: process.version,
  sqlite: db.prepare('SELECT sqlite_version() version').get()?.version,
  platform: process.platform,
  cpu: cpus()[0].model,
  rows: store.last,
  query: recentSql,
  before,
  after,
}
writeFileSync('docs/sql-results.json', `${JSON.stringify(info, null, 2)}\n`)
for (const r of [before, after]) console.log(r.plan, r.result, r.median, r.p95)
db.close()
