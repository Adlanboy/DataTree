import { api, token } from "./api.js";

type Pending = {file: File; key: string};
type UploadMeta = {
  folder: string;
  description: string;
  tags: string;
  visibility: "private" | "public" | "followers";
};
type UploadControl = {
  signal: AbortSignal;
  paused: () => boolean;
  progress: (received: number) => void;
  session: string | null;
};
type Receipt = {done?: unknown; offset?: unknown; id?: unknown};

export class UploadInputError extends Error {}

export const partBytes = 1024 ** 2;

// Reopen with the same key on retry. Only the server can say how many bytes
// arrived if the connection failed between an append and its response.
export async function sendParts({file, key}: Pending, meta: UploadMeta,
  {signal, paused, progress, session}: UploadControl): Promise<boolean> {
  const route = "/upload-parts/" + key;
  const send = (path: string, options: RequestInit) => {
    if (token() !== session) throw new UploadInputError("A sessão mudou. Abra a biblioteca novamente.");
    return api<Receipt>(path, {...options, signal});
  };
  const {name, size} = file;
  const type = file.type.split(";")[0].trim() || "application/octet-stream";
  const begin = await send(route, {method:"POST", body:JSON.stringify({name, size, type})});
  if (begin?.done === true) return true;
  const position = begin?.offset;
  if (typeof position !== "number" || !Number.isSafeInteger(position) || position < 0 || position > size) throw new UploadInputError("Posição de envio inválida.");
  let offset = position;
  progress(offset);
  while (offset < size) {
    if (paused()) return false;
    const end: number = Math.min(size, offset + partBytes);
    const reply = await send(route + "/" + offset, {
      method:"PUT", headers:{"Content-Type":"application/octet-stream"}, body:file.slice(offset,end),
    });
    if (reply?.offset !== end) throw new UploadInputError("Parte não confirmada pelo servidor.");
    offset = end;
    progress(offset);
  }
  if (paused()) return false;
  const result = await send("/files/upload/" + key + "/finish", {method:"POST", body:JSON.stringify(meta)});
  if (typeof result?.id !== "string" || !result.id) throw new UploadInputError("Envio não confirmado.");
  return true;
}
