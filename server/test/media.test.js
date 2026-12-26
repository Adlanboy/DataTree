import { before, after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import path from "node:path";
import os from "node:os";
import { mediaBytes } from "../test-helpers/media.js";
import sharp from "sharp";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "datatree-media-"));
process.env.DATA_DIR = path.join(root, "data");
process.env.UPLOAD_DIR = path.join(root, "uploads");
process.env.SEED_DEMO = "false";
process.env.DATATREE_USE_LOCAL_ENV = "false";
let server, db, base, owner, visitor;

const request = (route, user, { method = "GET", body, headers = {} } = {}) => {
  if (user) headers.Authorization = "Bearer " + user.token;
  if (body && !(body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(body);
  }
  return fetch(base + route, { method, headers, body });
};
async function json(route, user, method, body) {
  const response = await request(route, user, { method, body });
  const data = response.status === 204 ? null : await response.json();
  assert(response.ok, route + " " + JSON.stringify(data));
  return data;
}
function upload(type, bytes, name = "notas.txt", visibility = "private") {
  const body = new FormData();
  body.append("file", new Blob([bytes], { type }), name);
  body.append("visibility", visibility);
  return request("/api/files/upload", owner, { method: "POST", body });
}
before(async () => {
  const application = await import("../src/server.js");
  db = application.db;
  server = application.app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = "http://127.0.0.1:" + server.address().port;
  const register = (username) => json("/api/auth/register", null, "POST", {
    username, name: username, email: username + "@example.test", password: "Regression-123!",
  });
  owner = await register("autorvideo");
  visitor = await register("leitorvideo");
});
after(() => {
  server?.close();
  db?.close();
  fs.rmSync(root, { recursive: true, force: true });
});

test("stream protege intervalos, legendas, permissões e histórico por conta", async () => {
  const clip = mediaBytes["video/mp4"];
  const file = await (await upload("video/mp4", clip, "clipe.mp4", "public")).json();
  assert.equal(file.streamable, true);
  const route = "/api/files/" + file.id;
  const captions = { captions: "WEBVTT\n\n00:00.000 --> 00:01.000\nOi" };
  assert.equal((await request(route + "/captions", visitor, { method: "PUT", body: captions })).status, 404);
  await json(route + "/captions", owner, "PUT", captions);
  const response = await request(route + "/stream", visitor, { method: "POST" });
  const source = await response.json();
  assert.equal(source.url, route + "/stream");
  assert.equal(source.captions, true);
  const cookie = response.headers.get("set-cookie");
  assert.match(cookie, /HttpOnly.*SameSite=Strict/);
  assert(!cookie.includes(visitor.token));
  const headers = { Cookie: cookie.split(";")[0] };
  assert.equal((await request(source.url)).status, 404);
  assert.equal(await (await request(source.url + "/captions", null, { headers })).text(), captions.captions);
  const stream = (range) => request(source.url, null, { headers: { ...headers, Range: range } });
  const part = await stream("bytes=100-139");
  assert.equal(part.status, 206);
  assert.equal(part.headers.get("content-range"), "bytes 100-139/" + clip.length);
  assert.deepEqual(Buffer.from(await part.arrayBuffer()), clip.subarray(100,140));
  assert.equal((await stream("bytes=9000-")).status,416);
  for (const position of [4,6]) await json(route + "/progress", visitor, "PUT", { position });
  assert.equal((await json(route + "/stream", owner, "POST")).views,1);
  assert.equal((await json("/api/video-history",visitor))[0].position,6);
  assert.deepEqual(await json("/api/video-history",owner),[]);
  await json(route, owner, "PATCH", { visibility: "private" });
  assert.equal((await stream("bytes=0-9")).status,404);
  assert.equal((await request(route + "/stream",visitor,{method:"POST"})).status,404);
  assert.deepEqual(await json("/api/video-history",visitor),[]);
});

test("bloqueia formato falso e executável, remove metadados e aplica cota ao gravar", async () => {
  for (const [type,bytes,name] of [["image/png","texto","foto.png"], ["video/mp4","texto","filme.mp4"],
      ["application/octet-stream","MZ...","times.dat"], ["text/plain","oi","nota.exe"]])
    assert.equal((await upload(type,bytes,name)).status,400);
  const original = await sharp(mediaBytes["image/png"]).withMetadata().jpeg().toBuffer();
  assert((await sharp(original).metadata()).exif);
  const file = await (await upload("image/jpeg",original,"foto.jpg")).json();
  const bytes = Buffer.from(await (await request(file.downloadUrl,owner)).arrayBuffer());
  assert.equal((await sharp(bytes).metadata()).exif,undefined);
  const thumb = "/api/files/" + file.id + "/thumbnail";
  assert.equal((await request(thumb,visitor)).status,404);
  assert.equal((await request(thumb,owner)).headers.get("content-type"),"image/jpeg");
  db.prepare("UPDATE files SET size_bytes=? WHERE id=?").run(1024**3,file.id);
  assert.equal((await upload("text/plain","mais")).status,400);
  db.prepare("UPDATE files SET size_bytes=? WHERE id=?").run(bytes.length,file.id);
});

test("um link protegido requer a senha, é revogável e não conserva senha aberta", async () => {
  const file = await (await upload("text/plain","rascunho","nota.txt","public")).json();
  const endpoint = "/api/files/" + file.id + "/share";
  const password = "Senha de teste para link";
  const { path } = await json(endpoint, owner, "POST", { hours:1, password });
  assert.notEqual(db.prepare("SELECT password_hash FROM file_share_links WHERE file_id=?").get(file.id).password_hash,password);
  assert.match(await (await request(path)).text(), /Senha do link/);
  assert.equal((await request(path,null,{method:"POST",body:{password:"errada"}})).status,403);
  assert.equal(await (await request(path,null,{method:"POST",body:{password}})).text(),"rascunho");
  await json(endpoint, owner, "DELETE");
  assert.equal((await request(path)).status,404);
});

test("pastas, cópias, favoritos, índice e recuperação conservam o isolamento", async () => {
  const file = await (await upload("text/plain","nuvem de notas")).json();
  const lib = "/api/library", route = lib + "/" + file.id;
  await json(lib + "/folders",owner,"POST",{folder:"A/B"});
  const copy = await json(route + "/copy",owner,"POST",{folder:"A/B"});
  await json(route + "/favorite",owner,"PUT",{favorite:true});
  const data = await json(lib,owner);
  assert.deepEqual(data.favorites,[file.id]);
  assert(data.duplicates.includes(copy.id));
  assert.deepEqual(data.folders,["A","A/B"]);
  await json("/api/files/folders/rename",owner,"PATCH",{from:"A",to:"C"});
  assert.deepEqual((await json(lib,owner)).folders,["C","C/B"]);
  await json(route + "/extract",owner,"POST",{});
  assert.equal((await json(lib + "/search",owner,"POST",{query:"NUVEM"}))[0].id,file.id);
  assert.deepEqual(await json(lib + "/search",visitor,"POST",{query:"nuvem"}),[]);
  await json(lib + "/grants",owner,"POST",{folder:"C/B",mode:"read",username:visitor.user.username});
  const received = (await json(lib,visitor)).received[0];
  assert.equal(await (await request(received.downloadUrl,visitor)).text(),"nuvem de notas");
  const edit = () => request(lib + "/received/" + copy.id,visitor,{method:"PATCH",body:{description:"Atualizado"}});
  assert.equal((await edit()).status,404);
  await json(lib + "/grants",owner,"POST",{folder:"C/B",mode:"edit",username:visitor.user.username});
  assert.equal((await edit()).status,204);
  assert.equal((await json(lib + "/" + copy.id + "/revisions",owner)).length,1);
  await json("/api/files/" + copy.id,owner,"DELETE");
  assert.equal((await request(received.downloadUrl,visitor)).status,404);
  const restore = lib + "/trash/" + copy.id + "/restore";
  assert.equal((await request(restore,visitor,{method:"POST"})).status,404);
  const restored = await json(restore,owner,"POST");
  assert.equal(restored.visibility,"private");
  assert.notEqual(restored.id,copy.id);
  assert.equal(await (await request(restored.downloadUrl,owner)).text(),"nuvem de notas");
  assert.equal((await request(restored.downloadUrl,visitor)).status,403);
});

test("listas são pessoais e sugestões respeitam o histórico e o acesso atual", async () => {
  const file = await (await upload("video/webm",mediaBytes["video/webm"],"curto.webm","public")).json();
  await json("/api/posts",owner,"POST",{fileId:file.id,content:"Aula de teste"});
  const endpoint = "/api/video-collections";
  await json(endpoint + "/" + file.id,visitor,"PUT",{title:"Ver depois",add:true});
  assert.equal((await json(endpoint,visitor))[0].id,file.id);
  assert.deepEqual(await json(endpoint,owner),[]);
  assert((await json("/api/video-suggestions",visitor)).some((f) => f.id === file.id));
  await json("/api/files/" + file.id + "/progress",visitor,"PUT",{position:1});
  assert(!(await json("/api/video-suggestions",visitor)).some((f) => f.id === file.id));
  await json("/api/files/" + file.id,owner,"PATCH",{visibility:"private"});
  assert.deepEqual(await json(endpoint,visitor),[]);
  assert.equal((await request(endpoint + "/" + file.id,visitor,{method:"PUT",body:{title:"Ver depois",add:true}})).status,404);
});

if (process.env.DATATREE_FFMPEG === "1") {
  test("versão compacta reduz tamanho, atende intervalos e exige a permissão atual",async()=>{
    const input=path.join(root,"synthetic.mp4");
    execFileSync("ffmpeg",["-v","error","-f","lavfi","-i","testsrc2=size=854x480:rate=24:duration=1",
      "-c:v","libx264","-threads","1","-preset","ultrafast","-crf","15","-movflags","+faststart",input],{timeout:15000});
    const bytes=fs.readFileSync(input);
    const file=await (await upload("video/mp4",bytes,"aula.mp4","public")).json();
    const route="/api/files/"+file.id;
    const deadline=Date.now()+20000;
    while(!fs.existsSync(path.join(process.env.UPLOAD_DIR,"compact-"+file.id+".mp4")) && Date.now()<deadline)
      await new Promise(resolve=>setTimeout(resolve,100));
    const stream=await request(route+"/stream",visitor,{method:"POST"});
    const result=await stream.json();
    assert.equal(result.compact,true);
    const url=result.url+"?quality=360";
    const headers={Cookie:stream.headers.get("set-cookie").split(";")[0],Range:"bytes=0-23"};
    assert.equal((await request(url)).status,404);
    const partial=await request(url,null,{headers});
    assert.equal(partial.status,206);
    const size=Number(partial.headers.get("content-range").split("/")[1]);
    assert.ok(size>24 && size<bytes.length);
    assert.equal(Buffer.from(await partial.arrayBuffer()).toString("ascii",4,8),"ftyp");
    await json(route,owner,"PATCH",{visibility:"private"});
    assert.equal((await request(url,null,{headers})).status,404);
  });

  test("FFmpeg produz capa e recorta e junta dois arquivos próprios sem publicar o resultado", async () => {
    const f = await (await upload("video/webm",mediaBytes["video/webm"],"original.webm","public")).json();
    const g = await (await upload("video/mp4",mediaBytes["video/mp4"],"original.mp4")).json();
    const clips = [f,g].map((file) => ({fileId:file.id,start:0,seconds:0.1}));
    const endpoint = "/api/library/video-edit";
    assert.equal((await request(endpoint,visitor,{method:"POST",body:{clips}})).status,400);
    assert.equal((await request(endpoint,owner,{method:"POST",body:{clips:[{...clips[0],seconds:999}]}})).status,400);
    const thumbnail = await request("/api/files/" + f.id + "/thumbnail",owner);
    assert.equal(thumbnail.headers.get("content-type"),"image/jpeg");
    const output = await json(endpoint,owner,"POST",{clips});
    assert.equal(output.type,"video/mp4");
    assert.equal(output.visibility,"private");
    assert.equal((await request(output.downloadUrl,visitor)).status,403);
    assert(output.size > 500);
    // Flush queued work before the fixture folder is released.
    await request("/api/files/" + output.id + "/thumbnail",owner);
  });
}

test("cópia gzip preserva o conteúdo e não amplia a permissão do arquivo",async()=>{
  const {gunzipSync}=await import("node:zlib");
  const content="relatório de teste\n".repeat(100);
  const file=await (await upload("text/plain",content,"dados.txt","public")).json();
  const route="/api/library/"+file.id+"/copy";
  const body={gzip:true,folder:""};
  assert.equal((await request(route,visitor,{method:"POST",body})).status,404);
  const copy=await json(route,owner,"POST",body);
  assert.equal(copy.name,"dados.txt.gz");
  assert.equal(copy.visibility,"private");
  assert.equal((await request(copy.downloadUrl,visitor)).status,403);
  const bytes=Buffer.from(await (await request(copy.downloadUrl,owner)).arrayBuffer());
  assert.ok(bytes.length<Buffer.byteLength(content));
  assert.equal(gunzipSync(bytes).toString(),content);
});

if(process.env.DATATREE_TEST_OCR==="1") test("Tesseract só indexa a imagem a pedido do titular",async()=>{
  const svg='<svg width="940" height="220" xmlns="http://www.w3.org/2000/svg"><rect width="940" height="220" fill="white"/><text x="40" y="140" font-family="DejaVu Sans" font-size="82">DATATREE TEST</text></svg>';
  const bytes=await sharp(Buffer.from(svg)).png().toBuffer();
  const file=await (await upload("image/png",bytes,"scan.png")).json();
  const route="/api/library/"+file.id+"/extract";
  const search=user=>json("/api/library/search",user,"POST",{query:"DATATREE"});
  assert.deepEqual(await search(owner),[]);
  assert.equal((await request(route,visitor,{method:"POST",body:{}})).status,404);
  assert.match((await json(route,owner,"POST",{})).text,/DATATREE/i);
  assert.equal((await search(owner))[0].id,file.id);
  assert.deepEqual(await search(visitor),[]);
});
