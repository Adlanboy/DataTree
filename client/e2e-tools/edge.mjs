// Run the actual worker in a disposable local Workers runtime.
import {createRequire} from "node:module";
import {readFile} from "node:fs/promises";
import {fork} from "node:child_process";
import {once} from "node:events";
import {expect,request} from "@playwright/test";
import {mediaBytes} from "../../server/test-helpers/media.js";
import {account} from "../e2e/fixtures.js";

const {Miniflare,Response:WorkerResponse}=createRequire(import.meta.url)("miniflare");
const child=fork(new URL("../../server/test-helpers/isolated-server.js",import.meta.url),["edge"],{
  env:{NODE_ENV:"test",PATH:process.env.PATH,...(process.platform==="win32"?
    {SYSTEMROOT:process.env.SYSTEMROOT,TEMP:process.env.TEMP}:{})},execArgv:[]
});
const exit=once(child,"exit");
let edge,api;
try {
  const [origin]=await Promise.race([once(child,"message"),exit]);
  expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  api=await request.newContext({baseURL:origin});
  const owner=await account(api), viewer=await account(api);
  expect((await api.patch("/api/me/profile",{headers:owner.headers,data:{publicProfile:true}})).status()).toBe(200);
  const methods=[];
  edge=new Miniflare({host:"127.0.0.1",port:0,modules:true,compatibilityDate:"2025-05-01",
    script:await readFile(new URL("../../deploy/media-edge.mjs",import.meta.url),"utf8"),
    outboundService:async req=>{
      const url=new URL(req.url);
      if(url.origin!=="https://edge.example.invalid"||!url.pathname.startsWith("/api/files/")) throw Error("Destino inválido");
      methods.push(req.method);
      const headers=new Headers();
      for(const name of ["authorization","cookie","range"]) if(req.headers.has(name)) headers.set(name,req.headers.get(name));
      const response=await fetch(origin+url.pathname,{method:req.method,headers,redirect:"error"});
      return new WorkerResponse(req.method==="HEAD"?null:await response.arrayBuffer(),
        {status:response.status,headers:Object.fromEntries(response.headers)});
    }
  });
  for(const [mimeType,name,route] of [["image/png","foto.png","preview"],["video/webm","clip.webm","stream"]]){
    const sent=await api.post("/api/files/upload",{headers:owner.headers,multipart:{
      visibility:"public",file:{name,mimeType,buffer:mediaBytes[mimeType]}
    }});
    expect(sent.status()).toBe(201);
    const path="/api/files/"+(await sent.json()).id;
    const url=path+"/"+route;
    let headers=viewer.headers;
    if(route==="stream"){
      const ticket=await api.post(url,{headers:viewer.headers});
      expect(ticket.status()).toBe(200);
      headers={cookie:ticket.headers()["set-cookie"].split(";")[0]};
    }
    const get=async auth=>{
      methods.length=0;
      const response=await edge.dispatchFetch("https://edge.example.invalid"+url,{headers:auth});
      const body=Buffer.from(await response.arrayBuffer());
      return {status:response.status,body,headers:response.headers};
    };
    const first=await get(headers);
    expect(first.status).toBe(200);
    expect(methods).toEqual(["HEAD","GET"]);
    expect(first.body.length).toBeGreaterThan(0);
    await expect.poll(async()=>{
      const hit=await get(headers);
      expect(hit.body.equals(first.body)).toBe(true);
      expect(hit.headers.get("cache-control")).toContain("no-store");
      return methods.slice();
    }).toEqual(["HEAD"]);
    const anonymous=await get({});
    expect([401,403,404]).toContain(anonymous.status);
    expect(anonymous.body.equals(first.body)).toBe(false);
    const part=await get({...headers,range:"bytes=0-4"});
    expect(part.status).toBe(206);
    expect(part.body.equals(first.body.subarray(0,5))).toBe(true);
    expect((await api.patch(path,{headers:owner.headers,data:{visibility:"private"}})).ok()).toBe(true);
    const revoked=await get(headers);
    expect([403,404]).toContain(revoked.status);
    expect(revoked.body.equals(first.body)).toBe(false);
    console.log(mimeType,"acerto de cache, acesso anônimo recusado, Range e revogação conferidos");
  }
} finally {
  await edge?.dispose();
  await api?.dispose();
  if(child.connected) child.disconnect();
  await exit;
}
