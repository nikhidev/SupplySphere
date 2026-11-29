import {defineConfig} from '@playwright/test';
const baseURL='http://127.0.0.1:4510';
const testOnly='synthetic-browser-fixture-password';
export default defineConfig({
  testDir:'./tests/browser',workers:1,timeout:150000,expect:{timeout:25000},reporter:'list',
  use:{baseURL,channel:process.env.BROWSER_CHANNEL||undefined,viewport:{width:1440,height:900}},
  webServer:{command:'npm start',url:baseURL+'/',env:{PORT:'4510',SUPPLYSPHERE_EPHEMERAL:'1',
    ACCOUNT_PASSWORDS:JSON.stringify({planner:testOnly,warehouse:testOnly,quality:testOnly})},timeout:100000},
});
