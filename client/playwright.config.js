import {defineConfig} from "@playwright/test";
import {existsSync} from "node:fs";

// Separate production-mode pilots so unrelated suites do not share signup quotas,
// sessions, media, visibility settings or the same SQLite database.
const social=/[\\/](?:chat(?:-capture)?|feed|forwarding|space-live|spaces|commerce)\.spec\.js$/;
const storage=/[\\/](?:media-library|library-index|upload-parts|offline|install)\.spec\.js$/;
const baseURL=port=>"http://127.0.0.1:"+port;
export const pilot=port=>({command:"node e2e/pilot.js "+port,url:baseURL(port)+"/api/health",
  reuseExistingServer:false,gracefulShutdown:{signal:"SIGTERM",timeout:5000}});
export default defineConfig({
  testDir:"./e2e",workers:1,retries:0,timeout:45000,
  use:{baseURL:baseURL(3197),launchOptions:{
    ...(existsSync("/usr/bin/chromium")?{executablePath:"/usr/bin/chromium"}:{})
  }},
  projects:[
    {name:"interface",testIgnore:[social,storage]},
    {name:"social",testMatch:social,use:{baseURL:baseURL(3198)}},
    {name:"biblioteca",testMatch:storage,use:{baseURL:baseURL(3199)}}
  ],
  webServer:[3197,3198,3199].map(pilot)
});
