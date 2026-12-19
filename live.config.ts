import { defineConfig } from '@playwright/test'
if (!process.env.DEMO_URL) throw Error('DEMO_URL에 본인의 FleetOps 시연 주소를 지정하세요.')
export default defineConfig({
  testDir: 'tests',
  testMatch: 'live.spec.ts',
  workers: 1,
  timeout: 60000,
  expect: { timeout: 15000 },
  use: { baseURL: process.env.DEMO_URL, channel: process.env.BROWSER_CHANNEL || 'chrome', locale: 'ko-KR' },
})
