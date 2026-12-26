import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseAst } from "vite";
import { english } from "../english.js";
import { translations as media } from "../media-english.js";
import { labels as spaces } from "../space-english.js";

const src = fileURLToPath(new URL("../",import.meta.url));

// Only source literals passed to translation controls are interface copy.
// Dynamic inputs (e.g. a profile name or a provider message) stay out of the catalog.
function literals(node, check) {
  if (!node) return;
  if (node.type === "JSXExpressionContainer") return literals(node.expression,check);
  if (node.type === "ConditionalExpression") {
    literals(node.consequent,check);
    literals(node.alternate,check);
  }
  if (node.type === "LogicalExpression") literals(node.right,check);
  if (node.type === "Literal" && typeof node.value === "string") check(node.value);
  if (node.type === "TemplateLiteral" && !node.expressions.length) check(node.quasis[0].value.cooked);
}

test("cada texto estático traduzível possui entrada em inglês no catálogo do módulo", () => {
  const missing = [];
  for (const file of readdirSync(src,{recursive:true})) {
    if (!/\.jsx?$/.test(file) || /^test[\\/]/.test(file)) continue;
    const source = readFileSync(join(src,file),"utf8");
    const ast = parseAst(source,{jsx:true});
    const imports = ast.body.filter(n=>n.type==="ImportDeclaration").flatMap(n=>n.specifiers.map(s=>s.imported?.name));
    const local = imports.includes("useMediaLanguage") ? media : imports.includes("useSpaceLanguage") ? spaces : {};
    function inspect(node, dictionary=local) {
      literals(node,key=>{
        if (!key) return;
        const value = Object.hasOwn(dictionary,key) ? dictionary[key] : english[key];
        if (typeof value !== "string" || !value.trim()) {
          const line = source.slice(0,node.start).split("\n").length;
          missing.push(file + ":" + line + " " + JSON.stringify(key));
        }
      });
    }
    function visit(node) {
      if (!node || typeof node !== "object") return;
      if (node.type==="CallExpression" && node.callee.name==="t") inspect(node.arguments[0]);
      if (node.type==="JSXOpeningElement") {
        const component = node.name.name;
        for (const attr of node.attributes) {
          const name = attr.name?.name;
          if (component==="PageTitle" && ["kicker","title"].includes(name)) inspect(attr.value,english);
          if (name==="label" && component==="StatusLabel") inspect(attr.value,english);
          if (name==="label" && component==="MediaLabel") inspect(attr.value,media);
        }
      }
      for (const child of Object.values(node)) if (typeof child==="object") visit(child);
    }
    visit(ast);
  }
  assert.deepEqual(missing,[]);
});
