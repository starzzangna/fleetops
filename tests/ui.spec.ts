import { test, expect, type Page } from '@playwright/test'
import Axe from '@axe-core/playwright'
const open = async (p: Page) => {
  await p.goto('/')
  await expect(p.getByRole('button', { name: '연결 진단 · 실시간 연결' })).toBeVisible()
}
async function axe(p: Page) {
  const r = await new Axe({ page: p })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  expect(
    r.violations.map((x) => [x.id, x.nodes.slice(0, 2).map((n) => [n.target, n.failureSummary])]),
  ).toEqual([])
}
test('상태 점검은 서버 준비 여부만 보내고 이력을 노출하지 않습니다', async ({ request }) => {
  const res = await request.get('/healthz')
  expect(res.status()).toBe(200)
  expect(await res.json()).toEqual({ ok: true })
  expect(res.headers()['cache-control']).toBe('no-store')
  expect((await request.head('/healthz')).status()).toBe(200)
})
test('지도·표·목록 동기화와 검색 조건 URL·키보드 복원', async ({ page: p }) => {
  await open(p)
  await expect(p.locator('.marker')).toHaveCount(24)
  const input = p.getByRole('searchbox')
  await input.fill('없는번호')
  await expect(p.getByText('일치하는 차량이 없습니다.')).toBeVisible()
  await input.fill('광진')
  await p.getByLabel('상태 필터').selectOption('alert')
  await expect(p.locator('.marker')).toHaveCount(1)
  await p.getByText('표 보기').press('Enter')
  await p.reload()
  await expect(input).toHaveValue('광진')
  await expect(p.getByRole('table')).toContainText('FL-1003')
  const link = p.getByRole('button', { name: 'FL-1003', exact: true })
  await link.press('Enter')
  await expect(p.locator('.detail')).toContainText('연료 부족')
  await expect(p.locator('.aside')).toBeFocused()
  await p.keyboard.press('Escape')
  await expect(p.locator('.detail')).toHaveCount(0)
  await expect(link).toBeFocused()
  await p.getByRole('button', { name: '지도', exact: true }).click()
  await p.locator('.marker').click()
  await expect(p.locator('.marker')).toHaveAttribute('aria-pressed', 'true')
  await expect(p).toHaveURL(/id=FL-1003/)
  await p.goBack()
  await expect(p).not.toHaveURL(/id=FL-1003/)
  await expect(input).toBeVisible()
})
test('수동 연결 단절, 서버 진행, 재생과 확인 버튼 보호', async ({ page: p }) => {
  await open(p)
  await p.locator('.marker[aria-label^="FL-1003"]').click()
  await p.getByRole('button', { name: /연결 진단 ·/ }).click()
  const last = Number(
    (await p.locator('dialog dl div').filter({ hasText: '마지막 순번' }).locator('dd').innerText()).slice(1),
  )
  await p.getByRole('button', { name: '연결 중단' }).click()
  await expect(p.getByRole('button', { name: '경보 확인' })).toBeDisabled()
  await expect
    .poll(async () => (await (await p.request.get('/api/history')).json()).rows[0].seq)
    .toBeGreaterThan(last + 12)
  await p.getByRole('button', { name: '다시 연결' }).click()
  await expect(p.getByText(/연결 복구 · 누락 [1-9]/)).toBeVisible()
  await expect(p.getByRole('button', { name: '경보 확인' })).toBeEnabled()
})
test('실제 소켓 메시지 하나를 유실시켜 자동 재접속 확인', async ({ page: p }) => {
  let lost = false
  await p.routeWebSocket('**/stream?*', (route) => {
    const server = route.connectToServer()
    server.onMessage((raw) => {
      if (!lost && JSON.parse(raw.toString()).type === 'batch') {
        lost = true
        return
      }
      route.send(raw)
    })
  })
  await open(p)
  await expect(p.getByText(/연결 복구 · 누락 [1-9]/)).toBeVisible({ timeout: 10000 })
  await p.getByRole('button', { name: /연결 진단 ·/ }).click()
  await expect(p.locator('dialog dl div').filter({ hasText: '순번 누락 감지' }).locator('dd')).toHaveText(
    '1회',
  )
})
test('두 화면의 동시 확인은 한 번만 기록하고 이력에 표시', async ({ page: p, context }) => {
  const other = await context.newPage()
  for (const tab of [p, other]) {
    await open(tab)
    await tab.locator('.marker[aria-label^="FL-1008"]').click()
  }
  // 두 요청이 서버에 도달하기 전까지 전송을 보류해 경합을 재현합니다.
  let release = () => {}
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  let count = 0
  await context.route('**/api/confirm?*', async (r) => {
    if (++count === 2) release()
    await gate
    await r.continue()
  })
  const responses = [p, other].map((page) => page.waitForResponse((r) => r.url().includes('/api/confirm?')))
  await Promise.all([p, other].map((page) => page.getByRole('button', { name: '경보 확인' }).press('Enter')))
  expect((await Promise.all(responses)).map((r) => r.status()).sort()).toEqual([200, 409])

  for (const tab of [p, other]) await expect(tab.locator('.detail .badge')).not.toHaveText('경보')
  await p.getByText('이 차량의 이력 보기').click()
  await p.getByLabel('이벤트 유형').focus()
  await p.getByLabel('이벤트 유형').selectOption('ack')
  await expect(p.getByLabel('이벤트 유형')).toBeFocused()
  await expect(p.locator('tbody tr')).toHaveCount(1)
  await expect(p.locator('tbody')).toContainText('관제 01')
  await p.reload()
  await expect(p.locator('tbody')).toContainText('제한 속도 초과')
})
test('이력 조회 실패 재시도, 페이지 이동과 잘못된 조건 거부', async ({ page: p }) => {
  await open(p)
  await p.route('**/api/history*', (r) => r.abort(), { times: 1 })
  await p.getByRole('button', { name: '운행 이력' }).click()
  await p.getByText('다시 조회').click()
  await expect(p.locator('tbody tr')).toHaveCount(30)
  const seq = await p.locator('tbody tr').last().locator('td').nth(1).innerText()
  await p.getByRole('button', { name: '다음 페이지' }).click()
  await expect(p.locator('tbody tr').first().locator('td').nth(1)).toHaveText(`#${Number(seq.slice(1)) - 1}`)
  expect((await p.request.get('/api/history?kind=unknown')).status()).toBe(400)
  expect((await p.request.post('/api/confirm')).status()).toBe(403)
})
for (const width of [320, 390, 1440])
  test(`관제, 이력 화면 및 접근성 ${width}`, async ({ page: p }) => {
    await p.setViewportSize({ width, height: 844 })
    await open(p)
    const check = async () => {
      expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      await axe(p)
    }
    await check()
    await p.getByRole('button', { name: /연결 진단 ·/ }).press('Enter')
    await expect(p.getByRole('dialog')).toBeVisible()
    await p.keyboard.press('Escape')
    await expect(p.getByRole('button', { name: /연결 진단 ·/ })).toBeFocused()
    await p.locator('.marker[aria-label^="FL-1014"]').click()
    const label = p.locator('.marker.selected span')
    await expect(label).toBeVisible()
    const bounds = await p.locator('.map').boundingBox()
    const tag = await label.boundingBox()
    expect(bounds && tag && tag.y >= bounds.y && tag.x + tag.width <= bounds.x + bounds.width).toBeTruthy()
    await p.keyboard.press('Escape')
    await p.locator('.vehicle').first().press('Enter')
    await expect(p.locator('.detail')).toBeVisible()
    await check()
    await p.getByText('이 차량의 이력 보기').press('Enter')
    await expect(p.locator('tbody')).toBeVisible()
    await check()
  })
