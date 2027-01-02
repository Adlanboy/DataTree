import { mkdtempSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
const port=process.argv[2]||"3197";
if(!["3197","3198","3199"].includes(port)) throw Error("Porta de teste inválida.");
const root=mkdtempSync(path.join(tmpdir(),"datatree-e2e-"));
process.on("exit",()=>rmSync(root,{force:true,recursive:true}));
for(const key of Object.keys(process.env))
  if (/^(ROOT_AI_|DATATREE_|GOOGLE_|SMTP_|WEBAUTHN_|AWS_|IDENTITY_|PILOT_|REDIS_)/.test(key)) delete process.env[key];
Object.assign(process.env,{PORT:port,WEBAUTHN_ORIGIN:"http://localhost:"+port,PILOT_DATA_DIR:path.join(root,"data"),PILOT_UPLOAD_DIR:path.join(root,"uploads"),
  JWT_SECRET:randomBytes(48).toString("hex")});
// Opt into a disposable loopback relay only. Never reuse production TURN credentials.
if (process.env.E2E_TURN_PORT) {
  const port = Number(process.env.E2E_TURN_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !/^[a-f0-9]{96}$/i.test(process.env.E2E_TURN_SECRET || ""))
    throw new Error("Configuração de teste TURN inválida.");
  process.env.DATATREE_TURN_URL = "turn:127.0.0.1:" + port + "?transport=tcp";
  process.env.DATATREE_TURN_SECRET = process.env.E2E_TURN_SECRET;
}
await import("../../server/src/pilot.js");
