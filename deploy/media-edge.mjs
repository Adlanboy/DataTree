// Optional same-origin edge worker, scoped only to /api/files/*.
// Origin subrequests bypass platform caching. No cookie or bearer is part of a cache key.
export async function deliver(request,cache,origin,waitUntil) {
  const url=new URL(request.url);
  if(request.method!=="GET" || url.search || !/^\/api\/files\/[a-f0-9-]{36}\/(preview|stream)$/.test(url.pathname) ||
     [...request.headers.keys()].some(h=>h.startsWith("if-"))) return origin(request);
  const range=request.headers.get("range");
  if(range && !/^bytes=\d+-\d*$/.test(range)) return origin(request);
  const probe=new Request(request,{method:"HEAD",redirect:"manual"});
  probe.headers.delete("range");
  const checked=await origin(probe);
  if(checked.status!==200 || checked.headers.get("x-datatree-edge")!=="public-original") return origin(request);
  const etag=checked.headers.get("etag");
  if(!etag) return origin(request);
  url.searchParams.set("revision",etag);
  const key=new Request(url,{headers:range?{range}:{}});
  const hit=await cache.match(key);
  if(hit && hit.headers.get("etag")===etag && hit.status===(range?206:200)){
    const headers=new Headers(checked.headers);
    for(const name of ["content-length","content-range"]) if(hit.headers.has(name)) headers.set(name,hit.headers.get(name));
    headers.delete("x-datatree-edge");
    headers.set("Cache-Control","private, no-store");
    return new Response(hit.body,{status:hit.status,headers});
  }
  const response=await origin(request);
  if(!range && response.status===200 && response.headers.get("etag")===etag &&
    response.headers.get("x-datatree-edge")==="public-original" && !response.headers.has("set-cookie")) {
    const headers=new Headers({"cache-control":"public,max-age=60",etag});
    for(const name of ["content-type","content-length","accept-ranges"]) if(response.headers.has(name)) headers.set(name,response.headers.get(name));
    waitUntil(cache.put(key,new Response(response.clone().body,{headers})).catch(()=>{}));
  }
  return response;
}
export default {fetch(request,_env,ctx){
  return deliver(request,caches.default,r=>fetch(r,{cf:{cacheTtl:0,cacheEverything:false},redirect:"manual"}),p=>ctx.waitUntil(p));
}};
