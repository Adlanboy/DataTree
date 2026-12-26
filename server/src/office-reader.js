// Untrusted OOXML is parsed in a short-lived process. Only named XML parts are
// read into memory. No files are unpacked and no relationships are fetched.
import { openPromise } from "yauzl";
import { SaxesParser } from "saxes";
import { crc32 } from "node:zlib";

const limit = (ok) => { if (!ok) throw Error("Documento inválido ou acima do limite."); };
const local = name => name.split(":").at(-1);
const child = (node, name) => node.children.find(c => c.name === name);
function* descendants(node, name) {
  for (const c of node.children) {
    if (c.name === name) yield c;
    else yield* descendants(c, name);
  }
}
function content(node) {
  if (node.name === "t" || node.name === "v") return node.text;
  if (["del","instrText","rPh"].includes(node.name)) return "";
  if (node.name === "tab") return "\t";
  if (node.name === "br") return "\n";
  return node.children.map(content).join("");
}
function parse(bytes) {
  const parser = new SaxesParser();
  const stack = [{ children:[] }];
  let nodes = 0;
  parser.on("doctype", () => limit(false));
  parser.on("opentag", tag => {
    limit(++nodes <= 65000 && stack.length <= 64);
    const node = { name:local(tag.name), attrs:tag.attributes, children:[], text:"" };
    stack.at(-1).children.push(node);
    stack.push(node);
  });
  function text(value) {
    if (stack.length > 1) stack.at(-1).text += value;
  }
  parser.on("text",text);
  parser.on("cdata",text);
  parser.on("closetag", () => stack.pop());
  parser.write(new TextDecoder("utf-8",{ fatal:true }).decode(bytes)).close();
  return stack[0].children[0];
}

async function parts(zip) {
  const entries = new Map();
  limit(zip.entryCount <= 2000);
  for await (const entry of zip.eachEntry()) {
    limit(!entry.isEncrypted() && !entries.has(entry.fileName) && !/vbaProject\.bin$/i.test(entry.fileName));
    entries.set(entry.fileName,entry);
  }
  let remaining = 10 * 1024 ** 2;
  return async (name, optional = false) => {
    const entry = entries.get(name);
    if (optional && !entry) return;
    limit(entry && entry.uncompressedSize <= Math.min(remaining,4 * 1024 ** 2));
    const chunks = [];
    let size = 0;
    for await (const bytes of await zip.openReadStreamPromise(entry)) {
      size += bytes.length;
      limit(size <= entry.uncompressedSize);
      chunks.push(bytes);
    }
    remaining -= size;
    const bytes = Buffer.concat(chunks);
    limit(size === entry.uncompressedSize && crc32(bytes) === entry.crc32);
    return parse(bytes);
  };
}

function blocksOf(node, blocks) {
  for (const part of node.children) {
    if (part.name === "p") {
      const text = content(part);
      if (!text.trim()) continue;
      const style = child(child(part,"pPr") || {children:[]},"pStyle")?.attrs["w:val"];
      blocks.push({kind:/^(Heading|Title)/i.test(style) ? "heading" : "paragraph",text});
    } else if (part.name === "tbl") {
      const rows = [...descendants(part,"tr")].map(row =>
        [...descendants(row,"tc")].map(cell => [...descendants(cell,"p")].map(content).join("\n")));
      if (rows.length) blocks.push({kind:"table", rows});
    } else if (!["del","fallback","Fallback"].includes(part.name)) blocksOf(part,blocks);
  }
}
function sheetBlocks(sheet, strings) {
  const columns = new Set(), rows = [];
  let cells = 0, total = 0;
  for (const row of descendants(sheet,"row")) {
    if (["1","true"].includes(row.attrs.hidden)) continue;
    const values = new Map();
    for (const cell of row.children.filter(el => el.name === "c")) {
      const column = /^([A-Z]{1,3})\d+$/.exec(cell.attrs.r)?.[1];
      limit(column && ++cells <= 10000);
      let value = child(cell,"v")?.text ?? "";
      if (cell.attrs.t === "s") {
        limit(/^\d+$/.test(value) && Number(value) < strings.length);
        value = strings[Number(value)];
      } else if (cell.attrs.t === "inlineStr") value = content(cell);
      else if (cell.attrs.t === "b") value = value === "1" ? "Sim" : "Não";
      else if (!value && child(cell,"f")) value = "[sem valor salvo]";
      total += value.length;
      limit(total <= 180000);
      columns.add(column);
      values.set(column,value);
    }
    if (values.size) rows.push([row.attrs.r || String(rows.length+1),values]);
  }
  const labels = [...columns].sort((a,b) => a.length-b.length || a.localeCompare(b));
  limit(columns.size * rows.length <= 20000);
  return [{kind:"table", columns:["Linha",...labels], rows:rows.map(([n,values]) => [n,...labels.map(c => values.get(c) || "")])}];
}

async function readDocument(zip, kind) {
  const read = await parts(zip);
  if (kind === "word") {
    const root = await read("word/document.xml");
    limit(root.name === "document" && child(root,"body"));
    const blocks = [];
    blocksOf(child(root,"body"),blocks);
    return [{title:"Documento",blocks}];
  }
  const excel = kind === "excel";
  const [dir, base, item, pattern] = excel ?
    ["xl","workbook","sheet",/^worksheets\/sheet\d+\.xml$/] :
    ["ppt","presentation","sldId",/^slides\/slide\d+\.xml$/];
  const root = await read(dir + "/" + base + ".xml");
  const rels = await read(dir + "/_rels/" + base + ".xml.rels");
  const links = new Map();
  for (const {attrs} of rels.children)
    if (attrs.TargetMode !== "External") links.set(attrs.Id,attrs.Target);
  const shared = excel && await read("xl/sharedStrings.xml",true);
  const strings = shared ? [...descendants(shared,"si")].map(content) : [];
  const sections = [];
  let size = 0;
  for (const {attrs} of descendants(root,item)) {
    if (excel && ["hidden","veryHidden"].includes(attrs.state)) continue;
    const path = links.get(attrs["r:id"]);
    const relative = path?.startsWith("/"+dir+"/") ? path.slice(dir.length+2) : path;
    limit(pattern.test(relative) && sections.length < 100);
    const part = await read(dir + "/" + relative);
    limit(part.name === (excel ? "worksheet" : "sld"));
    const blocks = excel ? sheetBlocks(part,strings) : [];
    if (!excel) blocksOf(part,blocks);
    const title = excel ? attrs.name : "Slide " + (sections.length+1);
    sections.push({title,blocks});
    size += JSON.stringify(sections.at(-1)).length;
    limit(size <= 500000);
  }
  return sections;
}

try {
  const zip = await openPromise(process.argv[2], {autoClose:false,strictFileNames:true});
  try {
    const sections = await readDocument(zip, process.argv[3]);
    const data = JSON.stringify({sections});
    limit(sections.length && Buffer.byteLength(data) <= 1024 ** 2 &&
      sections.reduce((sum,s) => sum + s.blocks.length,0) <= 5000);
    process.stdout.write(data);
  } finally { zip.close(); }
} catch { process.exitCode = 1; }
