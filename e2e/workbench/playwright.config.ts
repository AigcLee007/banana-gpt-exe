import { defineConfig } from '@playwright/test'
export default defineConfig({
  preserveOutput: 'always',
  testDir: '.',
  workers: 1,
  retries: 0,
  outputDir: '../../output/workbench/visual',
  use: { baseURL: 'http://127.0.0.1:5198', deviceScaleFactor: 2, locale: 'zh-CN' },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5198 --strictPort',
    cwd: process.cwd(),
    url: 'http://127.0.0.1:5198',
    reuseExistingServer: false,
  },
})
