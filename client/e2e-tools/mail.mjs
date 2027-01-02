// Disposable SMTP receiver over verified TLS, bound only to loopback. No forwarding.
import {chromium,request,expect} from "@playwright/test";
import {fork,execFileSync} from "node:child_process";
import {once} from "node:events";
import {existsSync,mkdtempSync,readFileSync,rmSync} from "node:fs";
import {createServer} from "node:tls";
import {createInterface} from "node:readline";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {account} from "../e2e/fixtures.js";

const directory=mkdtempSync(join(tmpdir(),"dt-mail-"));
const key=join(directory,"key.pem"),cert=join(directory,"cert.pem");
const inbox=[];
let child,exit,browser,api,smtp,reject=true;
try {
  execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-days","1","-subj","/CN=localhost",
    "-addext","subjectAltName=IP:127.0.0.1","-keyout",key,"-out",cert],{stdio:"ignore"});
  smtp=createServer({key:readFileSync(key),cert:readFileSync(cert)},socket=>{
    const send=line=>socket.write(line+"\r\n");
    socket.setTimeout(10000,()=>socket.destroy());
    socket.on("error",()=>socket.destroy());
    let data;
    send("220 localhost");
    createInterface({input:socket}).on("line",line=>{
      if(data){
        if(line!==".") return void data.push(line);
        if(!reject) inbox.push(data.join("\n"));
        data=null;
        send(reject?"550 unavailable":"250 accepted");
      }else if(line==="DATA"){
        data=[];
        send("354 send message");
      }else if(line==="QUIT") socket.end("221 bye\r\n");
      else if(/^(EHLO|HELO|MAIL FROM:|RCPT TO:)/.test(line)) send("250 localhost");
      else send("500 unsupported");
    });
  });
  smtp.listen(0,"127.0.0.1");
  await once(smtp,"listening");
  child=fork(new URL("../../server/test-helpers/isolated-server.js",import.meta.url),["mail",String(smtp.address().port)],{
    env:{NODE_ENV:"test",PATH:process.env.PATH,NODE_EXTRA_CA_CERTS:cert,...(process.platform==="win32"?
      {SYSTEMROOT:process.env.SYSTEMROOT,TEMP:process.env.TEMP}:{})},execArgv:[]
  });
  exit=once(child,"exit");
  const [origin]=await Promise.race([once(child,"message"),exit]);
  expect(origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  api=await request.newContext({baseURL:origin});
  const person=await account(api), email=person.user.email;
  const verify="/api/me/security/verify";
  expect((await api.post(verify,{headers:person.headers,data:{}})).status()).toBe(503);
  expect(inbox.length).toBe(0);
  reject=false;
  browser=await chromium.launch(existsSync("/usr/bin/chromium")?{executablePath:"/usr/bin/chromium"}:{});
  const page=await browser.newPage();
  const click=name=>page.getByRole("button",{name,exact:true}).click();
  const mail=async(index,subject)=>{
    await expect.poll(()=>inbox.length).toBe(index+1);
    const message=inbox[index];
    expect(message.includes("To: "+email)&&message.includes("Subject: "+subject)).toBe(true);
    return message.trim().split("\n").at(-1);
  };
  await page.goto(origin+"/api/health");
  await page.evaluate(token=>localStorage.setItem("datatree_token",token),person.token);
  await page.goto(origin);
  await click("Configurações");
  await page.getByText("Segurança e dispositivos",{exact:true}).click();
  await click("Enviar código");
  const proof=await mail(0,"Confirmar email no DataTree");
  await page.getByLabel("Código recebido",{exact:true}).fill(proof);
  await click("Confirmar email");
  await expect(page.getByRole("heading",{name:"Email confirmado"})).toBeVisible();
  expect((await api.post(verify,{headers:person.headers,data:{code:proof}})).status()).toBe(400);
  const fresh=await browser.newPage();
  await fresh.goto(origin);
  await fresh.getByPlaceholder("Email",{exact:true}).fill(email);
  await fresh.getByText("Outras formas de acesso e ajuda",{exact:true}).click();
  await fresh.getByRole("button",{name:"Solicitar recuperação"}).click();
  const code=await mail(1,"Recuperar acesso");
  const password=randomUUID();
  await fresh.getByLabel("Código do email").fill(code);
  await fresh.getByLabel("Nova senha").fill(password);
  await fresh.getByRole("button",{name:"Redefinir senha"}).click();
  await expect(fresh.getByText("Senha alterada. Entre com a nova senha.")).toBeVisible();
  expect((await api.get("/api/me",{headers:person.headers})).status()).toBe(401);
  expect((await api.post("/api/auth/reset",{data:{email,code,password}})).status()).toBe(400);
  await fresh.getByPlaceholder("Senha",{exact:true}).fill(password);
  await fresh.getByRole("button",{name:"Continuar",exact:true}).click();
  await expect(fresh.getByRole("button",{name:"Configurações",exact:true})).toBeVisible();
  await mail(2,"Novo acesso ao DataTree");
  expect(inbox[2].includes(password)||inbox[2].includes(proof)||inbox[2].includes(code)).toBe(false);
  console.log("SMTPS local, recusa, verificação, recuperação, revogação e alerta conferidos.");
} finally {
  await browser?.close();
  await api?.dispose();
  if(child?.connected) child.disconnect();
  await exit;
  smtp?.close();
  rmSync(directory,{recursive:true,force:true});
}
