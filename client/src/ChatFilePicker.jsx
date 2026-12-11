import React, { useEffect, useState } from "react";
import { api } from "./api.js";

const normalize = (value) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export default function ChatFilePicker({ Modal, onClose, onPick, formatSize }) {
  const [files, setFiles] = useState(null);
  const [filter, setFilter] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    api("/files", { signal: controller.signal }).then((rows) => {
      if (!controller.signal.aborted) setFiles(rows);
    }).catch((reason) => {
      if (!controller.signal.aborted) setError(reason.message);
    });
    return () => controller.abort();
  }, [attempt]);

  const matches = files?.filter((file) => normalize(file.name).includes(normalize(filter.trim())));
  return (
    <Modal title="Anexar dos meus arquivos" onClose={onClose} className="chat-file-picker">
      <p>A pessoa na conversa poderá baixar o arquivo. Isso não altera a visibilidade dele em Arquivos.</p>
      {error ? <>
        <p className="error" role="alert">{error}</p>
        <button className="secondary" onClick={() => setAttempt((n) => n + 1)}>Tentar novamente</button>
      </> : !files ? <p role="status">Carregando teus arquivos…</p> : !files.length
        ? <p>Primeiro envie o arquivo na área Arquivos e depois selecione aqui.</p>
        : <>
          <label>Filtrar meus arquivos
            <input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} />
          </label>
          {!matches.length && <p role="status">Nenhum arquivo com esse nome.</p>}
          <ul className="chat-file-options">
            {matches.map((file) => <li key={file.id}>
              <button type="button" className="secondary" onClick={() => onPick(file)}>
                {file.name}<small>{formatSize(file.size)}</small>
              </button>
            </li>)}
          </ul>
        </>}
    </Modal>
  );
}
