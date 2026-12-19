import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests',
  testMatch: 'ui.spec.ts',
  workers: 1,
  timeout: 30000,
  use: {
    baseURL: 'http://127.0.0.1:4392',
    channel: process.env.BROWSER_CHANNEL || 'chrome',
    locale: 'ko-KR',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'node server/index.ts',
    env: { PORT: '4392', FLEET_DB: ':memory:', FLEET_SIZE: '24', FLEET_RATE: '6' },
    url: 'http://127.0.0.1:4392',
    timeout: 15000,
  },
})
