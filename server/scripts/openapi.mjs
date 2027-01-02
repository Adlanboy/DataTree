// Export the default contract without connecting to the operator's data or services.
import {mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {randomBytes} from "node:crypto";
import {openapi} from "../src/openapi.js";

const root=mkdtempSync(join(tmpdir(),"dt-contract-"));
try {
  for(const key of Object.keys(process.env))
    if(!["PATH","SYSTEMROOT","TEMP","TMP","TMPDIR"].includes(key.toUpperCase())) delete process.env[key];
  Object.assign(process.env,{NODE_ENV:"test",DATATREE_USE_LOCAL_ENV:"false",SEED_DEMO:"false",
    JWT_SECRET:randomBytes(48).toString("hex"),DATA_DIR:join(root,"data"),UPLOAD_DIR:join(root,"uploads")});
  const {app,db,closeEvents}=await import("../src/server.js");
  try {process.stdout.write(JSON.stringify(openapi(app),null,2)+"\n");}
  finally {closeEvents();db.close();}
} finally {rmSync(root,{recursive:true,force:true,maxRetries:3});}
