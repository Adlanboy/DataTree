import { useLanguage } from "./Locale.jsx";
import React, { useRef, useState } from "react";
import { api } from "./api.js";

export default function RenameFolder({ Modal, folder, filesCount, onClose, onRenamed, online }) {
  const { t } = useLanguage();
  const [name, setName] = useState(folder);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(false);
  const valid = name.trim() && name.trim() !== folder;
  async function rename(event) {
    event.preventDefault();
    if (!valid || active.current || !online) return;
    active.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await api("/files/folders/rename", {
        method: "PATCH", body: JSON.stringify({ from: folder, to: name.trim() }),
      });
      onRenamed(result.folder);
    } catch (reason) {
      setError(reason.message);
    } finally {
      active.current = false;
      setBusy(false);
    }
  }
  return <Modal title={t("Renomear pasta")} onClose={onClose} busy={busy}>
    <form className="file-batch" onSubmit={rename}>
      <p>{t(filesCount === 1 ? "A pasta “{folder}” tem 1 arquivo." : "A pasta “{folder}” tem {count} arquivos.")
        .replace("{count}", filesCount).replace("{folder}", () => folder)}{" "}
        {t("Todos ficam na pasta renomeada, mesmo os que não aparecem nos filtros.")}</p>
      <label>{t("Novo nome da pasta")}
        <input value={name} onChange={(event) => setName(event.target.value)} maxLength={255} required disabled={busy} />
      </label>
      {error && <p role="alert" className="error">{error}</p>}
      <button type="submit" className="primary" disabled={!valid || busy || !online}>
        {busy ? t("Renomeando…") : t("Salvar novo nome")}
      </button>
    </form>
  </Modal>;
}
