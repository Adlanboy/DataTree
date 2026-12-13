import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { config } from "./config.mjs";

const settings = config(process.env.DATATREE_HOST);
if (!existsSync(settings.webDir + "/index.html")) throw new Error("Execute npm run build na raiz antes de sincronizar.");
writeFileSync("capacitor.config.json", JSON.stringify(settings, null, 2));
execFileSync(process.execPath, ["node_modules/@capacitor/cli/bin/capacitor", "sync", "android"], { stdio: "inherit" });
const main = "android/app/src/main";
const resources = main + "/res/drawable-nodpi";
mkdirSync(resources, { recursive: true });
copyFileSync(settings.webDir + "/datatree-512.png", resources + "/datatree.png");
// Legacy launcher aliases must reference another mipmap (Android Lint ReferenceType).
const legacy = main + "/res/mipmap-nodpi";
mkdirSync(legacy, { recursive: true });
copyFileSync(settings.webDir + "/datatree-512.png", legacy + "/datatree.png");
const index = main + "/assets/public/index.html";
// Keep the plugin bridge unavailable to third-party scripts and frames.
const security = `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; connect-src 'self' wss://${settings.server.hostname}; style-src 'self' 'unsafe-inline'; img-src 'self' https: blob: data:; media-src 'self' blob:; frame-src blob:; object-src 'none'; base-uri 'none'; form-action 'self'">`;
let html = readFileSync(index, "utf8").replace("</head>", security + "</head>");
if (existsSync("android/app/google-services.json")) {
  html = html.replace("</head>", '<meta name="datatree-push" content="fcm"></head>');
}
writeFileSync(index, html);
if (settings.server.hostname.endsWith(".invalid")) {
  console.warn("Sem servidor configurado. Este pacote só permite testar a instalação e a interface offline.");
}
