import {defineConfig,devices} from '@playwright/test'

export default defineConfig({
 testDir:'./e2e',
 fullyParallel:false,
 workers:1,
 timeout:60_000,
 expect:{timeout:12_000},
 reporter:[['list'],['html',{open:'never'}]],
 globalSetup:'./e2e/global-setup.ts',
 use:{baseURL:'http://127.0.0.1:8765',trace:'retain-on-failure',screenshot:'only-on-failure'},
 projects:[{name:'chromium',use:{...devices['Desktop Chrome']}}],
})
