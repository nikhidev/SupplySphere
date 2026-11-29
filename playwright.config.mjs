import {defineConfig} from '@playwright/test';
const baseURL='http://127.0.0.1:4510';
const testOnly='synthetic-browser-fixture-password';
export default defineConfig({
  testDir:'./tests/browser',workers:1,timeout:210000,expect:{timeout:35000},reporter:'list',
  use:{baseURL,channel:process.env.BROWSER_CHANNEL||undefined,viewport:{width:1440,height:900},launchOptions:{args:['--disable-gpu','--no-proxy-server']}},
  webServer:{command:'npm start',url:baseURL+'/',env:{PORT:'4510',SUPPLYSPHERE_EPHEMERAL:'1',
    ACCOUNT_PASSWORDS:JSON.stringify({planner:testOnly,warehouse:testOnly,quality:testOnly})},timeout:100000},
});
