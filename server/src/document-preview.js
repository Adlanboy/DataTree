import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";

const run = promisify(execFile);
const reader = fileURLToPath(new URL("./office-reader.js",import.meta.url));
const officeTypes = new Map([
  ["application/vnd.openxmlformats-officedocument.wordprocessingml.document","word"],
  ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","excel"],
  ["application/vnd.openxmlformats-officedocument.presentationml.presentation","slides"]
]);
const env = {PATH:process.env.PATH, SystemRoot:process.env.SystemRoot, LC_ALL:"C"};
const opts = {env,timeout:8000,killSignal:"SIGKILL",maxBuffer:1024 ** 2};

async function office(file, uploadDir) {
  const kind = officeTypes.get(file.mime_type);
  if (!kind) throw Error("Formato não suportado.");
  const input = path.join(uploadDir,file.stored_name);
  const {stdout} = await run(process.execPath,["--max-old-space-size=96",reader,input,kind],opts);
  return JSON.parse(stdout);
}

export async function officeText(file,uploadDir) {
  const {sections} = await office(file,uploadDir);
  return sections.flatMap(section => section.blocks.map(block =>
    block.text ?? block.rows.map(row => row.join("\t")).join("\n"))).join("\n");
}

export async function renderDocument(file,uploadDir,page,asText) {
  if (!page) return {body:await office(file,uploadDir)};
  const input = path.join(uploadDir,file.stored_name);
  const info = await run("pdfinfo",[input],opts);
  const count = Number(/^Pages:\s+(\d+)\s*$/m.exec(info.stdout)?.[1]);
  if (!Number.isSafeInteger(count) || page > count) throw Error("Página inválida.");
  const range = ["-f",String(page),"-l",String(page)];
  if (asText) {
    const {stdout} = await run("pdftotext",[...range,"-enc","UTF-8",input,"-"],opts);
    return {count,body:{text:stdout.trim()}};
  }
  const {stdout} = await run("pdftoppm",[...range,"-singlefile","-scale-to","1280","-jpeg",input],
    {...opts,maxBuffer:4*1024**2,encoding:"buffer"});
  if (!stdout.length) throw Error("Página indisponível.");
  return {count,body:stdout};
}
