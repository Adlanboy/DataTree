import { api, token } from "./api.js";

export const partBytes = 1024 ** 2;

// Reopen with the same key on retry. Only the server can say how many bytes
// arrived if the connection failed between an append and its response.
export async function sendParts({file, key}, meta, {signal, paused, progress, session, t = key => key}) {
  const route = "/upload-parts/" + key;
  const send = (path, options) => {
    if (token() !== session) throw Error(t("A sessão mudou. Abra a biblioteca novamente."));
    return api(path, {...options, signal});
  };
  const {name, size} = file;
  const type = file.type.split(";")[0].trim() || "application/octet-stream";
  const begin = await send(route, {method:"POST", body:JSON.stringify({name, size, type})});
  if (begin.done) return true;
  let offset = begin.offset;
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > size) throw Error(t("Posição de envio inválida."));
  progress(offset);
  while (offset < size) {
    if (paused()) return false;
    const end = Math.min(size, offset + partBytes);
    const reply = await send(route + "/" + offset, {
      method:"PUT", headers:{"Content-Type":"application/octet-stream"}, body:file.slice(offset,end),
    });
    if (reply.offset !== end) throw Error(t("Parte não confirmada pelo servidor."));
    offset = end;
    progress(offset);
  }
  if (paused()) return false;
  await send("/files/upload/" + key + "/finish", {method:"POST", body:JSON.stringify(meta)});
  return true;
}
