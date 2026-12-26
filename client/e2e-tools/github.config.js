import {fileURLToPath} from "node:url";
import config,{pilot} from "../playwright.config.js";

export default {...config,projects:[{name:"github",testMatch:"github.spec.js"}],testDir:".",
  webServer:{...pilot(3197),cwd:fileURLToPath(new URL("..",import.meta.url))}};
