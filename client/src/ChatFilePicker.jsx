import {useLanguage} from "./Locale.jsx";
import { ChatSticker } from "./ChatSticker.jsx";
import React, { useEffect, useState } from "react";
import { api } from "./api.js";

const normalize = (value) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export default function ChatFilePicker({ Modal, onClose, onPick, onDeviceFile, formatSize }) {
  const { t } = useLanguage();
  const [files, setFiles] = useState(null);
  const [filter, setFilter] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [deviceError, setDeviceError] = useState("");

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
    <Modal title={t("Anexar dos meus arquivos")} onClose={onClose} className="chat-file-picker">
      <p>{t("A pessoa na conversa poderá baixar o anexo. Escolha um GIF, uma foto ou um documento do aparelho. O arquivo só é enviado ao tocar em Enviar.")}</p>
      <label className="chat-device-picker">{t("Escolher arquivo do aparelho")}
        <input type="file" onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          setDeviceError("");
          if (!file) return;
          if (file.size >= 50 * 1024 * 1024) {
            setDeviceError("Escolha um arquivo menor que 50 MB.");
            return;
          }
          onDeviceFile(file);
        }} />
      </label>
      <ChatSticker onDeviceFile={onDeviceFile}/>
      {deviceError && <p className="error" role="alert">{t(deviceError)}</p>}
      {error ? <>
        <p className="error" role="alert">{error}</p>
        <button className="secondary" onClick={() => setAttempt((n) => n + 1)}>{t("Tentar novamente")}</button>
      </> : !files ? <p role="status">{t("Carregando teus arquivos…")}</p> : !files.length
        ? <p>{t("Tu ainda não tens arquivos salvos. Pode escolher um direto do aparelho acima.")}</p>
        : <>
          <label>{t("Filtrar meus arquivos")}
            <input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} />
          </label>
          {!matches.length && <p role="status">{t("Nenhum arquivo com esse nome.")}</p>}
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
