import {test,expect} from "@playwright/test";
import {readFile} from "node:fs/promises";
import {account} from "./fixtures.js";
import {mediaBytes} from "../../server/test-helpers/media.js";

test("mapa usa região arredondada, exige abertura explícita e respeita revogação",async({page,request,context})=>{
  const owner=await account(request), viewer=await account(request);
  const update=async data=>{
    const result=await request.patch("/api/me/profile",{data,headers:{Authorization:"Bearer "+owner.token}});
    expect(result.status(),result.ok() ? "" : await result.text()).toBe(200);
  };
  const position={latitude:-5.81134,longitude:-35.20912};
  await update({...position,showOnMap:true,city:"Natal",avatarImage:mediaBytes["image/jpeg"].toString("base64"),
    identity:{location:{age:"adult",marker:true}}});
  await context.grantPermissions(["geolocation"],{origin:"http://127.0.0.1:3197"});
  await context.setGeolocation(position);
  let tiles=0;
  // No contact with map providers or disclosure of the test browser's location.
  await page.route("https://tile.openstreetmap.org/**",route=>{
    tiles++;
    return route.fulfill({contentType:"image/png",body:mediaBytes["image/png"]});
  });
  await page.addInitScript(token=>localStorage.setItem("datatree_token",token),viewer.token);
  await page.goto("/");
  const button=name=>page.getByRole("button",{name,exact:true});
  await button("Mapa").click();
  const response=page.waitForResponse(r=>r.url().endsWith("/api/map/discover"));
  await button("Usar localização uma vez").click();
  const query=await response;
  expect(query.request().postDataJSON()).toEqual({latitude:-5.8,longitude:-35.2});
  const body=await query.json();
  expect(body.people[0].region).toEqual({latitude:-5.8,longitude:-35.2});
  expect(tiles).toBe(0);
  await button("Abrir mapa da região").click();
  const map=page.getByRole("region",{name:"Mapa de áreas aproximadas"});
  const marker=map.locator(".region-marker");
  await expect(marker.locator("img")).toHaveAttribute("src",/^\/api\/avatars\/[a-f0-9]{32}$/);
  await expect.poll(()=>marker.locator("img").evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
  await expect.poll(()=>tiles).toBeGreaterThan(0);
  const initial=tiles;
  await button("Aproximar mapa").click();
  await expect.poll(()=>tiles).toBeGreaterThan(initial);
  await expect(map.locator(".leaflet-zoom-anim")).toHaveCount(0);
  const pane=map.locator(".leaflet-map-pane");
  const before=await pane.evaluate(el=>el.style.transform);
  const box=await map.boundingBox();
  await page.mouse.move(box.x+box.width*0.7,box.y+box.height/2);
  await page.mouse.down();
  await page.mouse.move(box.x+box.width*0.4,box.y+box.height/2,{steps:14});
  await page.mouse.up();
  await expect.poll(()=>pane.evaluate(el=>el.style.transform)).not.toBe(before);
  // Inertia may keep moving the pane after mouseup. It must survive the switch.
  const panned=await pane.elementHandle();
  const changeLanguage=lang=>page.evaluate(newValue=>{
    const key="datatree_language";
    localStorage.setItem(key,newValue);
    window.dispatchEvent(new StorageEvent("storage",{key,newValue}));
  },lang);
  await changeLanguage("en");
  const translated=page.getByRole("region",{name:"Approximate area map"});
  await expect(translated.getByRole("button",{name:"Zoom in",exact:true})).toBeVisible();
  await expect(translated.locator(".region-marker")).toHaveAttribute("aria-label","Profile of "+owner.user.name+" in this area");
  expect(await translated.locator(".leaflet-map-pane").evaluate((el,previous)=>el===previous,panned)).toBe(true);
  expect(await panned.evaluate(el=>el.style.transform)).not.toBe(before);
  await panned.dispose();
  await changeLanguage("pt-BR");
  await button("Voltar ao centro da região").click();
  await button("Encerrar consulta").click();
  await expect(map).toHaveCount(0);
  await update({showOnMap:false});
  await button("Usar localização uma vez").click();
  await expect(page.getByText("Nenhum perfil encontrado com estes filtros.")).toBeVisible();
  await expect(marker).toHaveCount(0);

  await test.step("cancelar o GPS no editor impede o uso da resposta anterior",async()=>{
    await page.getByRole("navigation",{name:"Navegação principal"}).getByRole("button",{name:"Meu perfil",exact:true}).click();
    await button("Editar perfil").click();
    const latitude=page.getByRole("spinbutton",{name:"Latitude"});
    const longitude=page.getByRole("spinbutton",{name:"Longitude"});
    await expect(latitude).toHaveValue("");
    await page.evaluate(()=>{
      // Retain one callback to reproduce a delayed permission dialog. The next
      // request goes through Chromium's permission and geolocation service.
      const geo=navigator.geolocation;
      Object.defineProperty(geo,"getCurrentPosition",{configurable:true,value:success=>{
        delete geo.getCurrentPosition;
        window.finishFirstReading=()=>success({coords:{latitude:41.129,longitude:8.337}});
      }});
    });
    await button("Preencher região do aparelho").click();
    await button("Cancelar localização").click();
    await button("Preencher região do aparelho").click();
    await expect(latitude).toHaveValue("-5.8");
    await page.evaluate(()=>window.finishFirstReading());
    await expect(latitude).toHaveValue("-5.8");
    await expect(longitude).toHaveValue("-35.2");
    const saved=page.waitForResponse(r=>r.url().endsWith("/api/me/profile")&&r.request().method()==="PATCH");
    await button("Salvar perfil").click();
    const response=await saved;
    expect(response.status()).toBe(200);
    const rounded={latitude:-5.8,longitude:-35.2,showOnMap:false};
    expect(response.request().postDataJSON()).toMatchObject(rounded);
    expect(await (await request.get("/api/me",{headers:viewer.headers})).json()).toMatchObject(rounded);
  });
});

test("busca por cidade abre vagas e eventos, exporta horário UTC e respeita retirada do diretório",async({page,request})=>{
  const {headers}=await account(request), viewer=await account(request);
  const name="Clube de cinema";
  const create=async (url,data)=>{
    const response=await request.post(url,{headers,data});
    expect(response.status(),response.ok()?"":await response.text()).toBe(201);
    return (await response.json()).id;
  };
  const id=await create("/api/spaces",{kind:"community",name,public:true,directory:true,city:"São Luís"});
  const path="/api/spaces/"+id;
  const event=await create(path+"/entries",{kind:"event",text:"Sessão, debate",startsAt:"2100-01-21T12:30:00Z",sharePublicly:true});
  const jobText="Projeção e som. "+"Atuação no cinema local. ".repeat(5)+"Fim do anúncio.";
  await create(path+"/entries",{kind:"job",text:jobText,sharePublicly:true});
  const directory=async()=> (await (await request.get("/api/v1/spaces")).json()).items.find(row=>row.id===id);
  expect(await directory()).toEqual({id,kind:"community",name,description:expect.any(String)});
  await page.addInitScript(token=>localStorage.setItem("datatree_token",token),viewer.token);
  await page.goto("/");
  const click=name=>page.getByRole("button",{name,exact:true}).click();
  await click("Mapa");
  await page.getByLabel("Cidade ou região").fill("sao luis");
  await click("Buscar na cidade");
  const community=page.getByRole("link",{name:"Comunidade · "+name});
  await expect(community).toHaveAttribute("href","/?space="+id);
  await click("Detalhes da vaga");
  await expect(page.getByText(jobText,{exact:true})).toBeVisible();
  await expect(page.getByRole("link",{name:"Salvar na agenda"})).toHaveCount(0);
  await click("Voltar à região");
  await click("Detalhes do evento");
  await expect(page.getByRole("heading",{name})).toBeVisible();
  const download=page.waitForEvent("download");
  await page.getByRole("link",{name:"Salvar na agenda"}).click();
  const calendar=await readFile(await (await download).path(),"utf8");
  expect(calendar).toContain("DTSTART:21000121T123000Z\r\nSUMMARY:Sessão\\, debate");
  expect(calendar).toContain("UID:"+event+"@datatree");
  await click("Voltar à região");
  expect((await request.patch(path,{headers,data:{name,public:false}})).ok()).toBe(true);
  expect(await directory()).toBeUndefined();
  const denied=page.waitForResponse(r=>r.url().endsWith(path+"/entries/"+event));
  await click("Detalhes do evento");
  expect((await denied).status()).toBe(404);
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("link",{name:"Salvar na agenda"})).toHaveCount(0);
  await click("Voltar à região");
  const refresh=page.waitForResponse(r=>r.url().includes("/api/spaces/local?"));
  await click("Buscar na cidade");
  expect(await (await refresh).json()).toEqual([]);
  await expect(community).toHaveCount(0);
});

test("mapa em inglês conserva nome e texto de anúncios escritos pelo autor",async({page,request})=>{
  const {headers}=await account(request), visitor=await account(request);
  const created=await request.post("/api/spaces",{headers,data:{name:"Espaços",kind:"community",city:"Fortaleza",public:true}});
  expect(created.status()).toBe(201);
  const {id}=await created.json();
  const job=await request.post("/api/spaces/"+id+"/entries",{headers,data:{kind:"job",sharePublicly:true,text:"Pessoas por perto"}});
  expect(job.status()).toBe(201);
  await page.addInitScript(token=>{
    localStorage.setItem("datatree_token",token);
    localStorage.setItem("datatree_language","en");
  },visitor.token);
  await page.goto("/");
  const click=name=>page.getByRole("button",{name,exact:true}).first().click();
  await click("Map");
  await page.getByLabel("City or region").fill("Fortaleza");
  await click("Search city");
  await expect(page.getByRole("link",{name:"Community · Espaços"})).toBeVisible();
  await click("Job details");
  await expect(page.getByRole("heading",{name:"Espaços",exact:true})).toBeVisible();
  await expect(page.getByText("Pessoas por perto",{exact:true})).toBeVisible();
  await click("Back to area");
  await click("End search");
  await expect(page.getByRole("link",{name:"Community · Espaços"})).toHaveCount(0);
});
