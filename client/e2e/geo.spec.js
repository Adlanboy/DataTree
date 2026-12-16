import {test,expect} from "@playwright/test";
import {randomUUID} from "node:crypto";
import {mediaBytes} from "../../server/test-helpers/media.js";

test("mapa usa região arredondada, exige abertura explícita e respeita revogação",async({page,request,context})=>{
  async function register(){
    const username="geo"+randomUUID().slice(0,7);
    const result=await request.post("/api/auth/register",{data:{username,name:username,email:username+"@example.org",password:randomUUID()}});
    expect(result.status()).toBe(201);
    return result.json();
  }
  const owner=await register(), viewer=await register();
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
  await button("Voltar ao centro da região").click();
  await button("Encerrar consulta").click();
  await expect(map).toHaveCount(0);
  await update({showOnMap:false});
  await button("Usar localização uma vez").click();
  await expect(page.getByText("Nenhum perfil encontrado com estes filtros.")).toBeVisible();
  await expect(marker).toHaveCount(0);
});
