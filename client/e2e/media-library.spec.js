import {test,expect} from "@playwright/test";
import {account,tone} from "./fixtures.js";
import {mediaBytes,sharp} from "../../server/test-helpers/media.js";

async function openFile(page,request,file) {
  const owner=await account(request), visitor=await account(request);
  const uploaded=await request.post("/api/files/upload",{headers:owner.headers,multipart:{file,visibility:"private"}});
  expect(uploaded.status()).toBe(201);
  const {id}=await uploaded.json();
  await page.addInitScript(token=>localStorage.setItem("datatree_token",token),owner.token);
  await page.goto("/");
  const button=name=>page.getByRole("button",{name,exact:true}).first();
  await button("Arquivos").click();
  const path="/api/files/"+id+"/stream";
  expect((await request.post(path,{headers:visitor.headers})).status()).toBe(404);
  const range=page.waitForResponse(r=>r.url().endsWith(path) && r.request().method()==="GET");
  await button("Visualizar "+file.name).click();
  expect((await range).status()).toBe(206);
  return {id,owner,visitor,button,path};
}

test("áudio privado troca velocidade e libera a mídia ao fechar mesmo em reprodução",async({page,request})=>{
  const {button,path}=await openFile(page,request,{name:"tom.wav",mimeType:"audio/wav",buffer:tone()});
  const audio=page.locator("audio[aria-label='tom.wav']");
  await expect(audio).toHaveAttribute("src",path);
  await expect.poll(()=>audio.evaluate(el=>el.duration)).toBe(3);
  const handle=await audio.elementHandle();
  await page.getByLabel("Velocidade").selectOption("1.5");
  await audio.evaluate(el=>el.play());
  await expect.poll(()=>audio.evaluate(el=>el.currentTime)).toBeGreaterThan(0);
  expect(await audio.evaluate(el=>el.playbackRate)).toBe(1.5);
  await button("Voltar aos arquivos").click();
  await expect.poll(()=>handle.evaluate(el=>el.paused && !el.hasAttribute("src"))).toBe(true);
});

test("playlist particular guarda, reproduz e retira o vídeo sem mostrá-lo a outra conta",async({page,request})=>{
  const {id,owner,visitor,button,path}=await openFile(page,request,{
    name:"curso.webm",mimeType:"video/webm",buffer:mediaBytes["video/webm"]});
  await page.getByText("Reprodução",{exact:true}).click();
  page.once("dialog",dialog=>dialog.accept("Estudos"));
  await button("Adicionar à playlist").click();
  await expect(page.getByText("Vídeo salvo em Estudos.")).toBeVisible();
  const list=async who=> (await request.get("/api/video-collections",{headers:who.headers})).json();
  expect(await list(visitor)).toEqual([]);
  expect(await list(owner)).toMatchObject([{id,collection:"Estudos"}]);
  await page.keyboard.press("Escape");
  await button("Vídeos").click();
  await page.getByText("Playlists e recomendações",{exact:true}).click();
  await page.getByLabel("Lista de reprodução").selectOption({label:"Estudos"});
  const panel=page.locator("details").filter({hasText:"Playlists e recomendações"});
  await panel.getByRole("button",{name:/curso.webm/}).click();
  await expect(panel.locator("video")).toHaveAttribute("src",path);
  await expect.poll(()=>panel.locator("video").evaluate(el=>el.readyState)).toBeGreaterThan(0);
  await button("Retirar da playlist").click();
  await expect.poll(()=>list(owner)).toEqual([]);
  await expect(panel.locator("video")).toHaveCount(0);
});

test("janela flutuante abre e volta para o vídeo autorizado",async({page,request})=>{
  const {button}=await openFile(page,request,{
    name:"janela.webm",mimeType:"video/webm",buffer:mediaBytes["video/webm"]});
  const video=page.locator("video");
  await expect.poll(()=>video.evaluate(el=>el.readyState)).toBeGreaterThan(0);
  await page.getByText("Reprodução",{exact:true}).click();
  const toggle=button("Janela flutuante");
  await toggle.click();
  await expect.poll(()=>video.evaluate(el=>document.pictureInPictureElement===el)).toBe(true);
  await toggle.click();
  await expect.poll(()=>page.evaluate(()=>document.pictureInPictureElement===null)).toBe(true);
});

test("digitalização revisada é enviada só depois da confirmação, sem o original nem metadados",async({page,request})=>{
  const original=await sharp({create:{width:320,height:200,channels:3,background:"#b63000"}})
    .withExif({IFD0:{Artist:"privado"}}).jpeg().toBuffer();
  const {headers,token}=await account(request);
  await page.addInitScript(value=>localStorage.setItem("datatree_token",value),token);
  await page.goto("/");
  await page.getByRole("button",{name:"Arquivos",exact:true}).first().click();
  await page.getByRole("button",{name:/Enviar arquivos/}).first().click();
  const modal=page.getByRole("dialog",{name:"Enviar arquivos"});
  const input=modal.getByLabel("Digitalizar com a câmera");
  await expect(input).toHaveAttribute("capture","environment");
  const scan=buffer=>input.setInputFiles({name:"foto.jpg",mimeType:"image/jpeg",buffer});
  const files=async()=> (await request.get("/api/files",{headers})).json();
  await scan(Buffer.from("inválida"));
  await expect(modal.getByRole("alert")).toContainText("Não foi possível ler");
  await modal.getByText("Descartar digitalização").click();
  await scan(original);
  await modal.getByText("Girar 90°").click();
  await modal.getByRole("slider").press("ArrowRight");
  await modal.getByLabel("Realçar texto em preto e branco").check();
  await modal.getByText("Adicionar ao envio").click();
  await expect(modal.getByText(/^documento-\d+\.jpg$/)).toBeVisible();
  expect(await files()).toEqual([]);
  await modal.getByRole("button",{name:"Enviar arquivos"}).click();
  await expect(modal).not.toBeVisible();
  const [file]=await files();
  expect(file.visibility).toBe("private");
  const bytes=await (await request.get(file.downloadUrl,{headers})).body();
  const image=sharp(bytes);
  const meta=await image.metadata();
  expect(meta.width).toBe(196);
  expect(meta.height).toBe(314);
  expect(meta.exif).toBeUndefined();
  const channels=(await image.stats()).channels.map(c=>c.mean);
  expect(Math.max(...channels)-Math.min(...channels)).toBeLessThan(2);
});
