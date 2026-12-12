import React, { useEffect, useRef, useState } from "react";
import { api, downloadFile } from "./api.js";

const all = { query: "", direction: "all", kind: "all" };

export default function ChatAttachments({ Modal, Preview, contact, onClose, formatDate, formatSize }) {
  const [filters, setFilters] = useState(all);
  const [applied, setApplied] = useState(all);
  const [files, setFiles] = useState([]);
  const [next, setNext] = useState(null);
  const [busy, setBusy] = useState(true);
  const [downloading, setDownloading] = useState(null);
  const [error, setError] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const [preview, setPreview] = useState(null);
  const previewTrigger = useRef(null);
  const active = useRef(null);
  const download = useRef(null);

  async function load(chosen, before) {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError("");
    if (!before) {
      setApplied(chosen);
      setFiles([]);
      setNext(null);
    }
    try {
      const result = await api(`/messages/${encodeURIComponent(contact.id)}/attachments/list`, {
        method: "POST", signal: controller.signal,
        body: JSON.stringify({ query: chosen.query, direction: chosen.direction,
          ...(chosen.kind !== "all" ? { kind: chosen.kind } : {}), ...(before ? { before } : {}) }),
      });
      if (!controller.signal.aborted) {
        setFiles((previous) => before ? [...previous, ...result.files] : result.files);
        setNext(result.nextCursor);
      }
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason.message);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  useEffect(() => {
    load(all);
    return () => {
      active.current?.abort();
      download.current?.abort();
    };
  }, [contact.id]);
  useEffect(() => {
    if (preview || !previewTrigger.current) return;
    previewTrigger.current.focus({ preventScroll: true });
    previewTrigger.current = null;
  }, [preview]);

  async function saveFile(file) {
    if (download.current) return;
    const controller = new AbortController();
    download.current = controller;
    setDownloading(file.messageId);
    setDownloadError("");
    try {
      await downloadFile(file, { signal: controller.signal, cache: "no-store" });
    } catch (reason) {
      if (controller.signal.aborted) return;
      setDownloadError(reason.message);
      if (reason.status === 404) setFiles((current) => current.filter((row) => row.messageId !== file.messageId));
    } finally {
      download.current = null;
      if (!controller.signal.aborted) setDownloading(null);
    }
  }

  return (
    <>
      <div hidden={Boolean(preview)}>
        <Modal title="Anexos da conversa" onClose={onClose} className="chat-attachments-panel">
          <p>Arquivos compartilhados com {contact.name}, do mais recente ao mais antigo.</p>
          <form className="chat-search-form" onSubmit={(event) => {
            event.preventDefault();
            load({ ...filters, query: filters.query.trim() });
          }}>
            <label>Nome do arquivo
              <input type="search" maxLength={96} value={filters.query}
                onChange={(event) => setFilters({ ...filters, query: event.target.value })} />
            </label>
            <label>Mostrar
              <select value={filters.direction} onChange={(event) => setFilters({ ...filters, direction: event.target.value })}>
                <option value="all">Todos</option>
                <option value="sent">Enviados</option>
                <option value="received">Recebidos</option>
              </select>
            </label>
            <label>Tipo
              <select value={filters.kind} onChange={(event) => setFilters({ ...filters, kind: event.target.value })}>
                <option value="all">Todos os formatos</option>
                <option value="images">Somente imagens</option>
                <option value="audio">Somente áudios</option>
              </select>
            </label>
            <button className="primary" disabled={busy}>Filtrar</button>
          </form>
          {busy && <p role="status">Carregando anexos…</p>}
          {error && <p className="error" role="alert">{error}</p>}
          {downloadError && <p className="error" role="alert">{downloadError}</p>}
          {!files.length && !busy && !error && !next && <p role="status">Nenhum anexo disponível com esses filtros.</p>}
          {!!files.length && <ul className="chat-search-results" aria-label="Arquivos compartilhados">
            {files.map((file) => <li key={file.messageId} className="card">
              <b>{file.name}</b>
              <p><small>{file.sent ? "Enviado por você" : "Recebido"} · {formatDate(file.createdAt)} · {formatSize(file.size)}</small></p>
              <div className="chat-attachment-actions">
                {file.previewUrl && <button type="button" className="secondary"
                  aria-label={`${file.previewKind === "audio" ? "Ouvir" : "Visualizar"} ${file.name}`}
                  onClick={(event) => {
                    previewTrigger.current = event.currentTarget;
                    setPreview(file);
                  }}>{file.previewKind === "audio" ? "Ouvir áudio" : "Visualizar foto"}</button>}
                <button className="secondary" disabled={downloading !== null} onClick={() => saveFile(file)}>
                  {downloading === file.messageId ? "Baixando…" : "Baixar arquivo"}
                </button>
              </div>
            </li>)}
          </ul>}
          {next && <button className="secondary" disabled={busy} onClick={() => load(applied, next)}>Mais anexos</button>}
        </Modal>
      </div>
      {preview && <Preview file={preview} onClose={() => setPreview(null)} />}
    </>
  );
}
