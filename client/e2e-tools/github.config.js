import {fileURLToPath} from "node:url";
import config from "../playwright.config.js";

export default {...config,testDir:".",testMatch:"github.spec.js",
  webServer:{...config.webServer,cwd:fileURLToPath(new URL("..",import.meta.url))}};
