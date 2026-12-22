import { useLanguage } from "./Locale.jsx";
import React, { useRef, useState } from "react";
import { api } from "./api.js";

export default function MoveFiles({ Modal, files, folders, onClose, onMoved, online }) {
  const { t } = useLanguage();
  const [destination, setDestination] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const active = useRef(false);
  const valid = destination && (destination !== "new:" || name.trim());

  async function move(event) {
    event.preventDefault();
    if (!valid || active.current || !online) return;
    const folder = destination === "new:" ? name.trim() : destination.slice("folder:".length);
    const ids = files.map((file) => file.id);
    active.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await api("/files/batch/folder", { method: "PATCH", body: JSON.stringify({ ids, folder }) });
      onMoved(result.folder);
    } catch (reason) {
      setError(reason.message);
    } finally {
      active.current = false;
      setBusy(false);
    }
  }

  return <Modal title={t("Mover arquivos")} onClose={onClose} busy={busy}>
    <form className="file-batch" onSubmit={move}>
      <p>{files.length === 1 ? t("1 arquivo selecionado") : `${files.length} ${t("arquivos selecionados")}`}. {t("O acesso aos arquivos não muda.")}</p>
      <ul className="file-move-list" aria-label={t("Arquivos selecionados")}>
        {files.map((file) => <li key={file.id}>{file.name}</li>)}
      </ul>
      <fieldset disabled={busy}>
        <label>{t("Destino")}
          <select value={destination} onChange={(event) => setDestination(event.target.value)} required>
            <option value="">{t("Escolha uma pasta")}</option>
            <option value="folder:">{t("Sem pasta")}</option>
            {folders.map((folder) => <option key={folder} value={`folder:${folder}`}>{folder}</option>)}
            <option value="new:">{t("Criar nova pasta")}</option>
          </select>
        </label>
        {destination === "new:" && <label>{t("Nome da nova pasta")}
          <input value={name} onChange={(event) => setName(event.target.value)} required maxLength={255} />
        </label>}
      </fieldset>
      {error && <p role="alert" className="error">{error}</p>}
      <button type="submit" className="primary" disabled={busy || !valid || !online}>
        {busy ? t("Movendo…") : t("Confirmar mudança de pasta")}
      </button>
    </form>
  </Modal>;
}
