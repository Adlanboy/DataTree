import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";

// Capacitor and Xcode currently consume plist via CommonJS. Guard the override
// until their dependency ranges accept the patched version directly.
test("o leitor plist corrigido atende ao Capacitor e ao adaptador de projeto",()=>{
  const require=createRequire(import.meta.url);
  const cli=createRequire(require.resolve("@capacitor/cli"));
  const plist=cli("plist");
  const adapter=createRequire(cli.resolve("xcode"))("simple-plist");
  const original={ DisplayName:"DataTree", Enabled:true, Files:["árvore","carta"] };
  assert.deepEqual(plist.parse(plist.build(original)),original);
  assert.deepEqual(adapter.parse(adapter.stringify(original)),original);
});
