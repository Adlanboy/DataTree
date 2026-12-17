import test from 'node:test';
import assert from 'node:assert/strict';
import {deliver} from '../../deploy/media-edge.mjs';
test('CDN revalida até em acerto e nunca armazena sessão, mídia revogada ou temporária',async()=>{
  let stored=null,visible=true,retrieved=0,probes=0;
  const path="https://example.org/api/files/12345678-1234-1234-1234-123456789012/stream";
  const cache={match:()=>stored?.clone(),put:async(key,value)=>{
    assert.equal(key.headers.has("cookie"),false);
    assert.equal(value.headers.has("authorization"),false);
    stored=value;
  }};
  const origin=req=>{
    if(!visible) return new Response(null,{status:403});
    const head=req.method==="HEAD";
    if(head) probes++; else retrieved++;
    return new Response(head?null:"asset",{headers:{etag:'"asset1"',"x-datatree-edge":"public-original","cache-control":"private, no-store"}});
  };
  const get=()=>deliver(new Request(path,{headers:{cookie:"test"}}),cache,origin,()=>{});
  assert.equal(await(await get()).text(),"asset");
  assert.equal(await(await get()).text(),"asset");
  assert.equal(retrieved,1);assert.equal(probes,2);
  visible=false;
  assert.equal((await get()).status,403);
  assert.equal((await deliver(new Request("https://example.org/api/messages/once/123/consume",{method:"POST"}),cache,origin,()=>{})).status,403);
});

test("objetos com o mesmo tamanho e data usam revisões distintas sem expor o nome físico",async()=>{
  const {edgeEligibility}=await import("../src/edge.js");
  const previous=process.env.DATATREE_PUBLIC_MEDIA_EDGE;
  process.env.DATATREE_PUBLIC_MEDIA_EDGE="1";
  const probe=(stored_name,visibility="public")=>{
    const headers=new Headers();
    edgeEligibility(headers,{stored_name,mime_type:"image/png",visibility});
    return headers.get("etag");
  };
  try{
    const name="12345678-1234-1234-1234-123456789012";
    assert.notEqual(probe(name),probe(name.slice(0,-1)+"3"));
    assert.ok(!probe(name).includes(name));
    assert.equal(probe(name,"private"),null);
    assert.equal(probe(name,"followers"),null);
  }finally{
    if(previous===undefined) delete process.env.DATATREE_PUBLIC_MEDIA_EDGE;
    else process.env.DATATREE_PUBLIC_MEDIA_EDGE=previous;
  }
});
