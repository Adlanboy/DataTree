import { before,after,test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync,rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { crc32,deflateRawSync } from "node:zlib";

// Generate minimal ZIPs in memory, including oversized parts
// for negative cases. Tests do not depend on a desktop office suite or Python.
function archive(parts) {
  const data=[],index=[];
  let offset=0;
  for (const [file,xml] of Object.entries(parts)) {
    const bytes=Buffer.from(xml),zip=deflateRawSync(bytes),name=Buffer.from(file);
    const h=Buffer.alloc(30),entry=Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50); h.writeUInt16LE(20,4); h.writeUInt16LE(8,8);
    h.writeUInt32LE(crc32(bytes),14); h.writeUInt32LE(zip.length,18);
    h.writeUInt32LE(bytes.length,22); h.writeUInt16LE(name.length,26);
    entry.writeUInt32LE(0x02014b50); entry.writeUInt16LE(20,4);
    h.copy(entry,6,4,30); entry.writeUInt32LE(offset,42);
    data.push(h,name,zip); index.push(entry,name);
    offset+=h.length+name.length+zip.length;
  }
  const end=Buffer.alloc(22),directory=Buffer.concat(index);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(index.length/2,8); end.writeUInt16LE(index.length/2,10);
  end.writeUInt32LE(directory.length,12); end.writeUInt32LE(offset,16);
  return Buffer.concat([...data,directory,end]);
}
const tmp=mkdtempSync(path.join(tmpdir(),"dt-doc-"));
Object.assign(process.env,{DATA_DIR:path.join(tmp,"data"),UPLOAD_DIR:path.join(tmp,"uploads"),
  SEED_DEMO:"false",DATATREE_USE_LOCAL_ENV:"false",DATATREE_S3_ENABLED:"0",REDIS_URL:""});
let server,app,owner,other;
async function call(endpoint,user,body) {
  return fetch("http://127.0.0.1:"+server.address().port+"/api"+endpoint,{
    headers:{...(user?{Authorization:"Bearer "+user.token}:{}),...(body && !(body instanceof FormData)?{"content-type":"application/json"}:{})},
    method:body?"POST":"GET",body:body instanceof FormData?body:JSON.stringify(body)});
}
before(async ()=>{
  app=await import("../src/server.js");
  server=app.app.listen(0,"127.0.0.1");
  await once(server,"listening");
  const register=async username=>(await call("/auth/register",null,{name:username,username,email:username+"@example.org",password:"Test-preview-1234!"})).json();
  owner=await register("docauthor"); other=await register("docguest");
});
after(()=>{
  server?.close(); app?.closeEvents(); app?.db.close(); rmSync(tmp,{recursive:true,force:true});
});
async function upload(ext,parts) {
  const kinds={docx:"wordprocessingml.document",xlsx:"spreadsheetml.sheet",pptx:"presentationml.presentation"};
  const type=ext==="pdf"?"application/pdf":"application/vnd.openxmlformats-officedocument."+kinds[ext];
  const form=new FormData();
  form.append("file",new Blob([ext==="pdf"?parts:archive(parts)],{type}),"test."+ext);
  const response=await call("/files/upload",owner,form);
  assert.equal(response.status,201);
  return "/library/"+(await response.json()).id;
}
const doc="<w:document><w:body><w:p><w:r><w:t>Olá &amp; você!</w:t></w:r></w:p></w:body></w:document>";
test("a prévia privada do DOCX não indexa sem pedido e bloqueia terceiros",async()=>{
  const route=await upload("docx",{"word/document.xml":doc});
  assert.equal((await call(route+"/document",other)).status,404);
  assert.equal((await call(route+"/document",null)).status,401);
  const response=await call(route+"/document",owner);
  assert.match(response.headers.get("cache-control"),/no-store/);
  assert.equal((await response.json()).sections[0].blocks[0].text,"Olá & você!");
  const search=async()=> (await call("/library/search",owner,{query:"você"})).json();
  assert.deepEqual(await search(),[]);
  assert.equal((await call(route+"/extract",owner,{})).status,200);
  assert.equal((await search()).length,1);
});

test("XLSX relaciona planilhas, resolve textos compartilhados e só usa resultados salvos",async()=>{
  const route=await upload("xlsx",{
    "xl/workbook.xml":'<workbook><sheet name="Resumo" r:id="r1"/><sheet name="Oculta" state="hidden"/></workbook>',
    "xl/_rels/workbook.xml.rels":'<Relationships><Relationship Id="r1" Target="worksheets/sheet3.xml"/></Relationships>',
    "xl/sharedStrings.xml":"<sst><si><t>Saldo</t></si></sst>",
    "xl/worksheets/sheet3.xml":'<worksheet><row r="4"><c r="B4" t="s"><v>0</v></c><c r="C4"><f>3+3</f><v>6</v></c></row></worksheet>'
  });
  const {sections}=await (await call(route+"/document",owner)).json();
  assert.equal(sections.length,1);
  assert.equal(sections[0].title,"Resumo");
  assert.deepEqual(sections[0].blocks[0],{kind:"table",columns:["Linha","B","C"],rows:[["4","Saldo","6"]]});
});
test("PPTX preserva a ordem declarada, ignora referências externas e rejeita slides externos",async()=>{
  const parts={
    "ppt/presentation.xml":'<p:presentation><p:sldId r:id="r2"/><p:sldId r:id="r1"/></p:presentation>',
    "ppt/_rels/presentation.xml.rels":'<Relationships><Relationship Id="r1" Target="slides/slide1.xml"/><Relationship Id="r2" Target="slides/slide2.xml"/></Relationships>',
    "ppt/slides/slide1.xml":"<p:sld><a:p><a:t>B</a:t></a:p></p:sld>",
    "ppt/slides/slide2.xml":"<p:sld><a:p><a:t>A</a:t></a:p></p:sld>"
  };
  const route=await upload("pptx",parts);
  const {sections}=await (await call(route+"/document",owner)).json();
  assert.deepEqual(sections.map(section=>section.blocks[0].text),["A","B"]);
  parts["ppt/_rels/presentation.xml.rels"]='<Relationships><Relationship Id="r2" TargetMode="External" Target="https://example.invalid"/></Relationships>';
  const ref=await upload("pptx",parts);
  assert.equal((await call(ref+"/document",owner)).status,422);
});
test("a prévia recusa DTD, macros, XML acima do limite e pacotes sem documento",async()=>{
  for (const parts of [
    {"word/document.xml":"<!DOCTYPE foo>"+doc},
    {"word/document.xml":doc,"word/vbaProject.bin":"macro"},
    {"word/document.xml":doc+" ".repeat(4*1024**2)},
    {"word/readme.xml":doc}
  ]) {
    const route=await upload("docx",parts);
    assert.equal((await call(route+"/document",owner)).status,422);
  }
});
test("PDF não aceita páginas inválidas nem outras contas",async()=>{
  const route=await upload("pdf","%PDF-1.4\n%%EOF");
  for(const n of [0,-1,1001,2.5]) assert.equal((await call(route+"/page/"+n,owner)).status,404);
  assert.equal((await call(route+"/page/1?text=1",other)).status,404);
});

if (process.env.DATATREE_TEST_POPPLER==="1") test("Poppler entrega imagem e texto da página solicitada",async()=>{
  const text="BT /F1 14 Tf 50 200 Td (DataTree) Tj ET";
  const body=["<< /Type /Catalog /Pages 2 0 R >>","<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    "<< /Length "+text.length+" >>\nstream\n"+text+"\nendstream","<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"];
  let pdf="%PDF-1.4\n",xref="xref\n0 6\n0000000000 65535 f \n";
  body.forEach((entry,i)=>{
    xref+=String(pdf.length).padStart(10,"0")+" 00000 n \n";
    pdf+=(i+1)+" 0 obj\n"+entry+"\nendobj\n";
  });
  pdf+=xref+"trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+pdf.length+"\n%%EOF\n";
  const route=await upload("pdf",pdf);
  const res=await call(route+"/page/1",owner);
  assert.equal(res.headers.get("content-type"),"image/jpeg");
  assert.equal(res.headers.get("x-page-count"),"1");
  assert.equal(Buffer.from(await res.arrayBuffer()).readUInt16BE(0),0xffd8);
  assert.equal((await (await call(route+"/page/1?text=1",owner)).json()).text,"DataTree");
  assert.equal((await call(route+"/page/2",owner)).status,422);
});
