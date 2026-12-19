import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'tests',
  testMatch: 'load.spec.ts',
  timeout: 60000,
  use: {
    channel: process.env.BROWSER_CHANNEL || 'chrome',
    locale: 'ko-KR',
    viewport: { width: 1440, height: 900 },
  },
  webServer: {
    command: 'node server/index.ts',
    env: {
      PORT: '4393',
      FLEET_DB: ':memory:',
      FLEET_SIZE: process.env.LOAD_SIZE || '1000',
      FLEET_RATE: process.env.LOAD_RATE || '200',
    },
    url: 'http://127.0.0.1:4393',
    timeout: 15000,
  },
})
