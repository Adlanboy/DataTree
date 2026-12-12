import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";
export default defineConfig({
  testDir:"./e2e",workers:1,retries:0,timeout:45000,
  use:{baseURL:"http://127.0.0.1:3197",launchOptions:{
    ...(existsSync("/usr/bin/chromium")?{executablePath:"/usr/bin/chromium"}:{})
  }},
  webServer:{command:"node e2e/pilot.js",url:"http://127.0.0.1:3197/api/health",reuseExistingServer:false,
    gracefulShutdown:{signal:"SIGTERM",timeout:5000}},
});
