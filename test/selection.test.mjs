import {test} from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {plan,changed} from "./selection.mjs";

test("combina módulos e testes individuais sem repetir arquivos ou build",()=>{
  const files=["client/src/Spaces.jsx","client/src/SpaceTools.jsx","client/src/test/spaces.test.jsx",
    "server/src/space-subscriptions.js","server/test/spaces.test.js","client/e2e/commerce.spec.js","test/pilot.test.mjs"];
  const result=plan(files);
  assert.equal(result.full,false);
  const flat=result.commands.flat();
  for(const name of ["src/test/spaces.test.jsx","src/test/translation-coverage.test.js","test/spaces.test.js",
    "test/channel-checkout.test.js","build","test:pilot","e2e/commerce.spec.js"])
    assert.equal(flat.filter(x=>x===name).length,1,name);
  assert.equal(result.commands.filter(step=>step[0]==="node").length,2);
});

test("arquivo removido, dependências, autenticação e critério desconhecido ampliam a seleção",()=>{
  for (const path of ["server/src/migrations.js","server/src/security/accounts.js","client/src/main.jsx",
    "client/package-lock.json","server/src/novidade.js","server/test/ausente.test.js"])
    assert.equal(plan([path]).full,true,path);
  assert.equal(plan(["client/src/Spaces.jsx"],false,()=>false).full,true);
  const all=plan([],true).commands;
  assert.ok(all.some(step=>step.join(" ")==="test"));
  assert.equal(all.filter(step=>step.includes("typecheck")).length,1);
  assert.ok(!all.some(step=>step.includes("build")),"npm test já compila o cliente");
  assert.equal(all.filter(step=>step.includes("sync")).length,1);
  assert.equal(all.filter(step=>step.includes("e2e")).length,1);
  assert.ok(all.some(step=>step.includes("mobile") && step.includes("test")));
});

test("documentos comuns não disparam compilações e o controle mantém a conferência",()=>{
  assert.deepEqual(plan(["README.md"]).commands,[]);
  assert.deepEqual(plan(["IMPLEMENTATION_STATUS.md"]).commands,[["run","status"]]);
});

test("lê alterações preparadas, exclusões, renomes e arquivos novos em relação ao commit escolhido",t=>{
  const cwd=mkdtempSync(join(tmpdir(),"dt-selection-"));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  // Hooks on the outer checkout may set these variables.
  const env={...process.env};
  for(const key of ["GIT_DIR","GIT_WORK_TREE","GIT_INDEX_FILE","GIT_COMMON_DIR"]) delete env[key];
  const git=(...args)=>execFileSync("git",args,{cwd,env,stdio:"pipe"});
  git("init","--quiet");
  const put=(name,value)=>writeFileSync(join(cwd,name),value);
  put("antigo.js","1");put("remover.js","2");put("local.js","3");put("antes.js","4");
  git("add",".");
  const commit=()=>git("-c","user.name=DataTree","-c","user.email=test@example.invalid","-c","commit.gpgsign=false","commit","-qm","Teste");
  commit();
  put("antes.js","5");git("add","antes.js");commit();
  git("mv","antigo.js","troca.js");git("rm","remover.js");put("local.js","6");put("novo arquivo.js","7");
  const expected=["antigo.js","troca.js","remover.js","local.js","novo arquivo.js"].sort();
  assert.deepEqual(changed("HEAD",cwd,env).sort(),expected);
  assert.deepEqual(changed("HEAD~1",cwd,env).sort(),[...expected,"antes.js"].sort());
});
