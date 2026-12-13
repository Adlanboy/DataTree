import React, { useEffect, useRef, useState } from "react";
import { api, token } from "./api.js";
import { partBytes, sendParts } from "./upload-parts.js";

import { usePoster } from "./media-stream.js";

export function FileIcon({ file }) {
  const ref = useRef(null);
  const preview = file.streamable !== undefined && /^(image\/(png|jpeg|gif|webp|avif)|video\/)/.test(file.type);
  const src = usePoster(ref, preview ? file : null);
  return <div className="file-icon" ref={ref}>{src ? <img alt="" src={src} /> :
    file.name.split(".").pop()?.slice(0, 4).toUpperCase()}</div>;
}

export const allFolders = "all:";
export const unfiled = "folder:";
export const defaultLibraryFilters = Object.freeze({ query: "", folder: allFolders, access: "all", order: "recent", kind: "all" });
export const folderName = (file) => (file.folder || "").trim();
export const fileAccessLabels = { private: "Somente eu", followers: "Seguidores", public: "Público" };
export const fileKindLabels = { image: "Imagens", video: "Vídeos", audio: "Áudios",
  document: "Documentos", archive: "Compactados", other: "Outros" };
const archives = new Set(["application/zip", "application/x-zip-compressed", "application/x-7z-compressed",
  "application/vnd.rar", "application/x-rar-compressed", "application/x-tar", "application/gzip"]);
const extensionGroups = {
  image: new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "svg", "heic", "heif", "bmp", "tif", "tiff"]),
  video: new Set(["mp4", "webm", "mov", "mkv", "avi", "m4v", "ogv"]),
  audio: new Set(["mp3", "wav", "ogg", "oga", "m4a", "flac", "aac", "opus"]),
  document: new Set(["pdf", "txt", "md", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp", "csv", "rtf"]),
  archive: new Set(["zip", "rar", "7z", "tar", "gz", "tgz"]),
};
function fileKind(file) {
  const type = (file.type || "").toLowerCase().split(";")[0].trim();
  const family = type.split("/")[0];
  if (["image", "video", "audio"].includes(family)) return family;
  if (type === "application/ogg") return "audio";
  if (archives.has(type)) return "archive";
  if (family === "text" || ["application/pdf", "application/rtf", "application/msword"].includes(type) ||
      /^application\/vnd\.(openxmlformats-officedocument\.|oasis\.opendocument\.|ms-)/.test(type)) return "document";
  if (!type || type === "application/octet-stream") {
    const extension = /\.([^.]+)$/.exec(file.name.toLowerCase())?.[1];
    return Object.keys(extensionGroups).find((kind) => extensionGroups[kind].has(extension)) || "other";
  }
  return "other";
}
const compareNames = new Intl.Collator("pt-BR", { numeric: true, sensitivity: "base" });
const normalized = (value) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export function filterFiles(files, query, folder, access = "all", order = "recent", kind = "all") {
  const words = normalized(query).trim().split(/\s+/).filter(Boolean);
  const matches = files.filter((file) => {
    if (folder !== allFolders && folderName(file) !== folder.slice("folder:".length)) return false;
    if (access !== "all" && file.visibility !== access) return false;
    if (kind !== "all" && fileKind(file) !== kind) return false;
    const text = normalized([file.name, folderName(file), file.tags, file.description].filter(Boolean).join(" "));
    return words.every((word) => text.includes(word));
  });
  if (order === "name") matches.sort((a, b) => compareNames.compare(a.name, b.name));
  else if (order === "size") matches.sort((a, b) => b.size - a.size || compareNames.compare(a.name, b.name));
  return matches;
}

const maxFiles = 10;
const maxBytes = 50 * 1024 * 1024;
const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)),
  (byte) => byte.toString(16).padStart(2, "0")).join("");

export function UploadBatch({ Modal, onClose, onUploaded, initialFolder, fmtSize, online = true }) {
  const [pending, setPending] = useState([]);
  const [meta, setMeta] = useState({ visibility: "private", folder: initialFolder, description: "", tags: "" });
  const [status, setStatus] = useState(null);
  const [parallel, setParallel] = useState(false);
  const [error, setError] = useState("");
  const [pauseQueued, setPauseQueued] = useState(false);
  const [pauseReason, setPauseReason] = useState("");
  const [progress, setProgress] = useState({});
  const session = useRef(token());
  const sending = useRef(null);
  const chunked = pending.some(item => item.file.size > partBytes);
  const totalBytes = pending.reduce((sum,item) => sum + item.file.size, 0);
  const received = pending.reduce((sum,item) => sum + (progress[item.key] || 0), 0);
  function discard(item) {
    if (item.file.size > partBytes && token() === session.current)
      api("/upload-parts/" + item.key, {method:"DELETE"}).catch(() => {}); // Offline sessions expire automatically.
  }
  function close() {
    if (sending.current) return;
    pending.forEach(discard);
    onClose();
  }
  const pauseRequested = useRef(false);
  const busy = Boolean(status);
  useEffect(() => () => sending.current?.abort(), []);

  function select(event) {
    const selected = Array.from(event.target.files || []);
    event.target.value = "";
    setError("");
    if (!selected.length) return;
    const valid = selected.filter((file) => file.size <= maxBytes && file.name.length <= 255);
    if (valid.length + pending.length > maxFiles) {
      setError("Você pode selecionar até 10 arquivos por envio. Escolha um grupo menor.");
      return;
    }
    if (valid.length < selected.length) setError("Arquivos com mais de 50 MB ou nome muito longo não foram adicionados.");
    setPending((items) => [...items, ...valid.map((file) => ({ file, key: newKey(), error: "" }))]);
  }

  async function upload(event) {
    event.preventDefault();
    if (sending.current || !pending.length || !online || navigator.onLine === false) return;
    const controller = new AbortController();
    sending.current = controller;
    const { signal } = controller;
    const failed = [];
    let sent = 0;
    let attempted = 0;
    let pausedPart = false;
    let lostNetwork = false;
    pauseRequested.current = false;
    setPauseReason("");
    setPauseQueued(false);
    setError("");
    async function worker() {
      while (attempted < pending.length) {
        if (lostNetwork) break;
        const index = attempted;
        const item = pending[index];
        if (signal.aborted || pauseRequested.current) break;
        if (navigator.onLine === false) {
          lostNetwork = true;
          break;
        }
        attempted++;
        setStatus({ index: index + 1, total: pending.length, name: item.file.name });
        const report = bytes => setProgress(previous => ({...previous, [item.key]:bytes}));
        try {
          if (token() !== session.current) throw Error("A sessão mudou. Abra a biblioteca novamente.");
          if (item.file.size > partBytes) {
            const done = await sendParts(item, meta, {
              signal, session:session.current, progress:report, paused:() => pauseRequested.current || lostNetwork,
            });
            if (!done) {
              pausedPart = true;
              failed.push({...item,error:""});
              break;
            }
          } else {
            const body = new FormData();
            body.append("file", item.file);
            for (const [key, value] of Object.entries(meta)) body.append(key, value);
            await api("/files/upload", {
              method: "POST", headers: { "X-Upload-Key": item.key }, body, signal,
            });
          }
          report(item.file.size);
          sent++;
        } catch (failure) {
          lostNetwork ||= failure instanceof TypeError || navigator.onLine === false;
          failed.push({ ...item, error: lostNetwork ? "Envio não confirmado." : failure.message });
          if (lostNetwork) break;
        }
      }
    }
    await Promise.all(Array.from({ length: parallel ? 3 : 1 }, worker));
    sending.current = null;
    if (signal.aborted) return;
    const reason = lostNetwork ? "network" : pausedPart || attempted < pending.length ? "manual" : "";
    const remaining = [...failed, ...pending.slice(attempted)];
    setStatus(null);
    setPauseQueued(false);
    setPauseReason(reason);
    setPending(remaining);
    if (failed.length && !reason)
      setError(`${sent} enviado(s); ${failed.length} pendente(s). Tentar de novo envia só os pendentes.`);
    onUploaded({ sent, remaining: remaining.length });
  }

  function change(key) {
    return (event) => setMeta((prev) => ({ ...prev, [key]: event.target.value }));
  }

  return (
    <Modal title="Enviar arquivos" onClose={close} busy={busy}>
      <form className="file-batch" onSubmit={upload}>
        <fieldset disabled={busy}>
          <div className="drop-files" onDragOver={(event) => event.preventDefault()} onDrop={(event) => {
            event.preventDefault();
            if (!busy) select({ target: { files: event.dataTransfer.files } });
          }}>Arraste arquivos para cá</div>
          <label>Digitalizar com a câmera
            <input type="file" accept="image/*" capture="environment" onChange={select} />
          </label>
          <label className="check">
            <input style={{ width: "auto" }} type="checkbox" checked={parallel} onChange={(e) => setParallel(e.target.checked)} />
            Enviar até três arquivos ao mesmo tempo
          </label>
          <label>Selecionar arquivos <input type="file" multiple onChange={select} /></label>
          <small>Até 10 arquivos por vez, com 50 MB por arquivo.</small>
          {pending.length > 0 && (
            <ul className="file-batch-list">
              {pending.map((item) => (
                <li key={item.key}>
                  <div><strong>{item.file.name}</strong><small>{fmtSize(item.file.size)}</small>
                    {item.file.size > partBytes && progress[item.key] !== undefined &&
                      <small>{fmtSize(progress[item.key])} recebidos pelo servidor</small>}
                    {item.error && <small className="file-batch-error">{item.error}</small>}</div>
                  <button type="button" className="secondary" aria-label={`Remover ${item.file.name}`}
                    onClick={() => { discard(item); setPending((items) => items.filter((row) => row.key !== item.key)); }}>Retirar</button>
                </li>
              ))}
            </ul>
          )}
          <label>Pasta <input placeholder="Sem pasta" maxLength={255} value={meta.folder} onChange={change("folder")} /></label>
          <label>Tags <input placeholder="trabalho, faculdade…" maxLength={500} value={meta.tags} onChange={change("tags")} /></label>
          <label>Descrição <textarea maxLength={5000} value={meta.description} onChange={change("description")} /></label>
          <label>Quem pode acessar
            <select value={meta.visibility} onChange={change("visibility")}>
              <option value="private">Somente eu</option>
              <option value="followers">Seguidores</option>
              <option value="public">Público</option>
            </select>
          </label>
          <small>Esta pasta e a mesma regra de acesso valem para todo o envio.</small>
        </fieldset>
        {error && <div className="error" role="alert">{error}</div>}
        {status && <progress value={received} max={totalBytes || 1} aria-label="Progresso do lote" />}
        {status && <p role="status">Enviando {status.index} de {status.total}: {status.name}.
          {pauseQueued && (chunked ? " O lote vai pausar depois da parte em andamento." : " O lote vai pausar depois deste arquivo.")}</p>}
        {!busy && pending.length > 0 && (!online || pauseReason) && <p role="status">
          {!online ? "Sem conexão. Os arquivos selecionados ficam nesta janela."
            : pauseReason === "network" ? "Não deu para confirmar o envio. Continue a partir dos arquivos pendentes."
              : "Envio pausado. Continue enquanto esta janela estiver aberta."}
        </p>}
        <div className="file-batch-controls">
          {status && (chunked || status.index < status.total) && <button type="button" className="secondary" disabled={pauseQueued}
            onClick={() => {
              pauseRequested.current = true;
              setPauseQueued(true);
            }}>{chunked ? "Pausar envio" : "Pausar após este arquivo"}</button>}
          <button type="submit" className="primary" disabled={!pending.length || busy || !online}>
            {busy ? "Enviando…" : pauseReason ? "Continuar envio"
              : pending.some((item) => item.error) ? "Tentar novamente" : "Enviar arquivos"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
