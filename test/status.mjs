import {readFileSync,writeFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import assert from "node:assert/strict";

const file=fileURLToPath(new URL("../IMPLEMENTATION_STATUS.md",import.meta.url));
const statuses=["pendente","em desenvolvimento","implementada","validada","bloqueada"];
const source=readFileSync(file,"utf8");
const endOfLine=source.includes("\r\n")?"\r\n":"\n";
const lines=source.split(endOfLine);
const totals=Object.fromEntries(statuses.map(name=>[name,0]));
const groups={A:45,B:72,C:91,D:117,E:137,F:166,G:191,H:224,I:241,J:274,K:300};
const byGroup={};
const rows=lines.filter(line=>/^\|\d/.test(line));
assert.equal(rows.length,300,"A matriz deve conter exatamente 300 itens");
for(const [index,row] of rows.entries()){
  const [,number,group,name,state,end]=row.split("|");
  const expected=Object.keys(groups).find(key=>groups[key]>=index+1);
  assert.equal(number,String(index+1),"Item ausente, repetido ou fora de ordem");
  assert.equal(group,expected,"Módulo incorreto no item "+number);
  assert.ok(name?.trim() && statuses.includes(state) && end==="","Linha inválida no item "+number);
  totals[state]++;
  byGroup[group]??=Object.fromEntries(statuses.map(state=>[state,0]));
  byGroup[group][state]++;
}
const summary=statuses.map(name=>name+" "+totals[name]).join(" · ");
const line=lines.findIndex(value=>value.startsWith("pendente "));
assert.notEqual(line,-1,"Linha de totais ausente");
if(process.argv[2]==="--write" && lines[line]!==summary){
  lines[line]=summary;
  writeFileSync(file,lines.join(endOfLine));
}
assert.equal(lines[line],summary,"Totais divergentes. Para recalcular use npm run status -- --write");
console.table(byGroup);
console.log(summary);
