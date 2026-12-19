import { test, expect, type Page } from '@playwright/test'
import Axe from '@axe-core/playwright'
import type { Frame } from '../shared/model'
async function open(page: Page) {
  await page.goto('/')
  await expect(page.getByRole('button', { name: '연결 진단 · 실시간 연결' })).toBeVisible()
  await expect(page.locator('.marker')).toHaveCount(24)
}
test('WSS 스트림과 소켓 종료 후 누락 구간 복구', async ({ page }) => {
  const frames: Frame[] = []
  const urls: string[] = []

  let interrupted = false
  await page.routeWebSocket('**/stream?*', (route) => {
    urls.push(route.url())
    const server = route.connectToServer()
    server.onMessage((raw) => {
      const frame: Frame = JSON.parse(raw.toString())
      frames.push(frame)
      if (!interrupted && frame.type === 'batch' && frame.events.length > 0) {
        interrupted = true
        route.close({ code: 1011, reason: 'test' })
        return
      }
      route.send(raw)
    })
  })
  await open(page)
  await expect(page.getByText(/연결 복구 · 누락 [1-9]/)).toBeVisible({ timeout: 25000 })
  await expect
    .poll(() => frames.filter((f) => f.type === 'batch' && f.events.length > 0).length)
    .toBeGreaterThan(1)
  expect(urls.length).toBeGreaterThanOrEqual(2)
  expect(urls.every((url) => url.startsWith('wss://'))).toBeTruthy()
  expect(frames.some((f) => f.type === 'replay' && f.events.length > 0)).toBeTruthy()
})
test('두 창의 경보 확인 요청 경합과 SQL 이력 검증', async ({ page, context }) => {
  test.skip(process.env.CONFIRM_DEMO !== '1', '공유 데모의 경보 한 건을 확인하는 검사입니다.')
  const other = await context.newPage()
  await Promise.all([open(page), open(other)])
  const id = (await page.locator('.alarms button b').first().innerText()).trim()
  const tabs = [page, other]
  const counts = await page.request.get(`/api/history?id=${id}&kind=ack`)
  expect(counts.ok()).toBeTruthy()
  const old = (await counts.json()).rows[0]?.seq || 0
  for (const tab of tabs) await tab.locator('.alarms button').filter({ hasText: id }).click()
  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  let n = 0
  await context.route('**/api/confirm?*', async (r) => {
    if (++n === 2) release()
    await gate
    await r.continue()
  })
  const responses = tabs.map((t) => t.waitForResponse((r) => r.url().includes('/api/confirm?')))
  await Promise.all(tabs.map((t) => t.getByRole('button', { name: '경보 확인' }).press('Enter')))
  const result = await Promise.all(responses)
  expect(result.map((r) => r.status()).sort()).toEqual([200, 409])
  // 두 요청의 결과를 실제로 저장된 이력과 대조합니다.
  const response = await page.request.get(`/api/history?id=${id}&kind=ack`)
  expect(response.ok()).toBeTruthy()
  const history = await response.json()
  const added = history.rows.filter((r: { seq: number }) => r.seq > old)
  expect(added).toHaveLength(1)
  const seq = added[0].seq
  for (const tab of tabs) await expect(tab.locator('.detail .badge')).not.toHaveText('경보')
  await page.getByText('이 차량의 이력 보기').click()
  await page.getByLabel('이벤트 유형').selectOption('ack')
  await expect(page.locator('tbody tr').first()).toContainText(`#${seq}`)
  await expect(page.locator('tbody tr').first()).toContainText('관제 01')
  console.log(
    '확인 기록',
    id,
    seq,
    result.map((r) => r.status()),
  )
})
for (const width of [320, 390, 1440])
  test(`공개 관제와 이력 키보드·접근성 ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 })
    await open(page)
    const check = async () => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      const result = await new Axe({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze()
      expect(result.violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([])
    }
    await check()
    const diag = page.getByRole('button', { name: /연결 진단 ·/ })
    await diag.press('Enter')
    await expect(page.getByRole('dialog')).toContainText('WebSocket · WSS')
    await page.keyboard.press('Escape')
    await expect(diag).toBeFocused()
    await page.getByRole('searchbox').fill('FL-1003')
    await page.getByRole('button', { name: '표 보기' }).press('Enter')
    await page.reload()
    const car = page.getByRole('button', { name: 'FL-1003', exact: true })
    await car.press('Enter')
    await expect(page.locator('.aside')).toBeFocused()
    await check()
    await page.keyboard.press('Escape')
    await expect(car).toBeFocused()
    await car.press('Enter')
    await page.getByText('이 차량의 이력 보기').press('Enter')
    await expect(page.locator('tbody')).toBeVisible()
    await expect(page.locator('.summary')).toContainText('평균')
    await check()
  })
