import { test, expect } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
test('대량 수신 중 필터 결과 표시 시간', async ({ page, browser }) => {
  const size = Number(process.env.LOAD_SIZE || 1000),
    rate = Number(process.env.LOAD_RATE || 200)
  let batches = 0,
    signals = 0
  page.on('websocket', (socket) =>
    socket.on('framereceived', (frame) => {
      const f = JSON.parse(frame.payload.toString())
      if (f.type === 'batch') {
        batches++
        signals += f.events.length
      }
    }),
  )
  await page.goto('http://127.0.0.1:4393/')
  await expect(page.locator('.number').first()).toContainText(size.toLocaleString('en-US'))
  const input = page.getByRole('searchbox')
  const ms: number[] = []
  for (let i = 0; i < 33; i++) {
    const term = i % 2 ? 'FL-1003' : 'FL-1002'
    const t = performance.now()
    await input.fill(term)
    await expect(page.locator('.vehicle')).toHaveCount(1)
    await expect(page.locator('.vehicle b')).toHaveText(term)
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    )
    if (i >= 2) ms.push(+(performance.now() - t).toFixed(2))
    if (i % 6 === 0) {
      const before = batches
      await expect.poll(() => batches).toBeGreaterThan(before)
    }
  }
  expect(signals).toEqual(batches * rate)
  const sorted = [...ms].sort((a, b) => a - b)
  const result = {
    size,
    rate,
    batches,
    signals,
    chrome: browser.version(),
    cpu: cpus()[0].model,
    viewport: page.viewportSize(),
    median: sorted[15],
    p95: sorted[29],
    ms,
  }
  writeFileSync('docs/ui-results.json', `${JSON.stringify(result, null, 2)}\n`)
  console.log('화면 반응 ms', result.median, result.p95, batches, signals)
})
