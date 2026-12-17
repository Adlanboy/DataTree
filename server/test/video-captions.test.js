import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { toWebVtt } from "../src/ai/video-captions.js";

test("legendas rejeitam tempos ausentes ou inválidos e não inserem marcação", () => {
  assert.throws(() => toWebVtt([]));
  assert.match(toWebVtt([{start:0,end:12.48,text:"Fim"}],11),/--> 00:00:11.000/);
  assert.throws(()=>toWebVtt([{start:12,end:13,text:"Fim"}],11));
  assert.throws(() => toWebVtt([{start:1,end:0,text:"Oi"}]));
  assert.throws(() => toWebVtt([{start:0,end:602,text:"Oi"}]));
  const cues = toWebVtt([{start:0,end:2.5,text:"<script>Alô</script>"}]);
  assert.match(cues,/WEBVTT\n\n00:00:00.000 --> 00:00:02.500/);
  assert(!cues.includes("<"));
});

if (process.env.DATATREE_FFMPEG === "1") {
  test("apenas o titular com consentimento pode enviar áudio e consumir a cota de legendas",async (t) => {
    const temp = await fs.mkdtemp(path.join(os.tmpdir(),"dt-captions-"));
    let requests = 0, received;
    const remote = createServer(async (req,res) => {
      requests++;
      const chunks=[];
      for await (const chunk of req) chunks.push(chunk);
      received=Buffer.concat(chunks).toString("latin1");
      res.setHeader("Content-Type","application/json");
      res.end(JSON.stringify({segments:[{start:0,end:0.5,text:"Teste"}]}));
    });
    remote.listen(0,"127.0.0.1");
    await once(remote,"listening");
    const provider = "http://127.0.0.1:" + remote.address().port;
    for (const key of Object.keys(process.env)) if (/^(ROOT_AI_|DATATREE_S3_|REDIS_)/.test(key)) delete process.env[key];
    Object.assign(process.env,{ROOT_AI_URL:provider,ROOT_AI_MODEL:"local",ROOT_AI_AUDIO_MODEL:"test",
      ROOT_AI_DAILY:"1",SEED_DEMO:"false",DATATREE_USE_LOCAL_ENV:"false",DATA_DIR:path.join(temp,"data"),
      UPLOAD_DIR:path.join(temp,"uploads")});
    const {app,db}=await import("../src/server.js");
    const server = app.listen(0,"127.0.0.1");
    t.after(async () => {server.close();remote.close();db.close();await fs.rm(temp,{recursive:true,force:true});});
    await once(server,"listening");
    const base = "http://127.0.0.1:" + server.address().port + "/api";
    const register = async (username) => (await fetch(base + "/auth/register",{
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({username,name:username,email:username+"@example.org",password:"My-test-password-84"}),
    })).json();
    const owner=await register("produtor"), outsider=await register("outro");
    const bytes=execFileSync("ffmpeg",["-nostdin","-loglevel","error","-f","lavfi","-i","color=c=black:s=48x48",
      "-f","lavfi","-i","sine=frequency=110","-t","1","-threads","1","-c:v","libvpx","-c:a","libopus","-f","webm","pipe:1"]);
    const form = new FormData();
    form.set("file",new Blob([bytes],{type:"video/webm"}),"aula.webm");
    const upload = await fetch(base+"/files/upload",{method:"POST",headers:{Authorization:"Bearer "+owner.token},body:form});
    assert.equal(upload.status,201);
    const {id}=await upload.json();
    const generate = (who,consent,origin=provider) => fetch(base + "/assistant/video-captions",{
      method:"POST",headers:{Authorization:"Bearer "+who.token,"Content-Type":"application/json"},
      body:JSON.stringify({fileId:id,consent,provider:origin}),
    });
    assert.equal((await generate(owner,false)).status,403);
    assert.equal((await generate(owner,true,"https://invalid.example")).status,403);
    assert.equal((await generate(outsider,true)).status,404);
    assert.equal(requests,0);
    const result = await generate(owner,true);
    assert.equal(result.status,200);
    assert.match((await result.json()).captions,/Teste/);
    assert.equal(db.prepare("SELECT count(*) n FROM video_settings WHERE file_id=?").get(id).n,0);
    assert.match(received,/filename="audio.mp3"/);
    assert.match(received,/verbose_json/);
    assert(!received.includes("aula.webm"));
    assert.equal((await generate(owner,true)).status,429);
    assert.equal(requests,1);
  });
}
