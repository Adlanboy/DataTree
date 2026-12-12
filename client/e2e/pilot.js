import { mkdtempSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
const root=mkdtempSync(path.join(tmpdir(),"datatree-e2e-"));
process.on("exit",()=>rmSync(root,{force:true,recursive:true}));
for(const key of Object.keys(process.env))
  if (/^(ROOT_AI_|DATATREE_|GOOGLE_|SMTP_|WEBAUTHN_|AWS_|IDENTITY_|PILOT_|REDIS_)/.test(key)) delete process.env[key];
Object.assign(process.env,{PORT:"3197",WEBAUTHN_ORIGIN:"http://localhost:3197",PILOT_DATA_DIR:path.join(root,"data"),PILOT_UPLOAD_DIR:path.join(root,"uploads"),
  JWT_SECRET:randomBytes(48).toString("hex")});
await import("../../server/src/pilot.js");
