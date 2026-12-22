import { useLanguage } from "./Locale.jsx";
import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { request } from "./api.js";

export default function FileTextPreview({ file, Modal, onClose }) {
  const { t } = useLanguage();
  const [state, setState] = useState({ data: null, error: "" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setState({ data: null, error: "" });
    request(file.previewUrl, { cache: "no-store", signal }).then((response) => response.json())
      .then((data) => { if (!signal.aborted) setState({ data, error: "" }); })
      .catch((error) => { if (!signal.aborted) setState({ data: null, error: error.message }); });
    return () => controller.abort();
  }, [file.previewUrl, attempt]);

  return createPortal(<Modal title={t("Prévia de texto")} className="file-text-viewer" onClose={onClose}>
    <p className="file-text-name">{file.name}</p>
    {state.error ? <p role="alert" className="error">
      {state.error} <button type="button" className="secondary" onClick={() => setAttempt((value) => value + 1)}>{t("Tentar novamente")}</button>
    </p> : state.data ? <>
      {state.data.truncated && <p role="status">{t("Mostrando só o início. Baixe o arquivo para ler tudo.")}</p>}
      {state.data.text ? <pre tabIndex={0} aria-label={t("Conteúdo do arquivo")}>{state.data.text}</pre> : <p>{t("Arquivo vazio.")}</p>}
    </> : <p role="status">{t("Carregando texto…")}</p>}
  </Modal>, document.body);
}
