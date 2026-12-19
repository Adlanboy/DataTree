import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, downloadFile } from "../api.js";
import { ProtectedVideo } from "../Videos.jsx";
import FileShare from "../FileShare.jsx";
import FileTextPreview from "../FileTextPreview.jsx";
import FileAudioPreview from "../FileAudioPreview.jsx";
import MoveFiles from "../MoveFiles.jsx";
import RenameFolder from "../RenameFolder.jsx";
import { UploadBatch, allFolders, unfiled, defaultLibraryFilters, filterFiles, fileAccessLabels, fileKindLabels, folderName } from "../LibraryTools.jsx";
import { FileIcon } from "../LibraryTools.jsx";
import { Loading, fmtSize, ProtectedImage, PageTitle, Modal } from "./Shared.jsx";

const fileSelectionLimit = 50;

const LibraryPanel = React.lazy(() => import("../LibraryPanel.jsx"));

function Files({ live, username, onFlash, refresh, online = true, filters, onFilters }) {
  const [files, setFiles] = useState([]),
    [organizing, setOrganizing] = useState(null),
    [emptyFolders, setEmptyFolders] = useState([]),
    [open, setOpen] = useState(false),
    [editing, setEditing] = useState(null),
    [sharing, setSharing] = useState(null),
    [previewing, setPreviewing] = useState(null),
    [selecting, setSelecting] = useState(false),
    [selectedFiles, setSelectedFiles] = useState([]),
    [moving, setMoving] = useState(null),
    [renamingFolder, setRenamingFolder] = useState(null),
    [localFilters, setLocalFilters] = useState(defaultLibraryFilters),
    [fetching, setFetching] = useState(true),
    [loadError, setLoadError] = useState("");
  const { query: fileSearch, folder, access: accessFilter, order: fileOrder, kind: kindFilter = "all" } = filters ?? localFilters;
  const setFilters = onFilters ?? setLocalFilters;
  const changeFilter = (key, value) => setFilters((previous) => ({ ...previous, [key]: value }));
  const folders = [...new Set([...emptyFolders, ...files.map(folderName).filter(Boolean)])].sort((a, b) => a.localeCompare(b, "pt-BR"));
  const effectiveFolder = folder === unfiled || folders.includes(folder.slice("folder:".length)) ? folder : allFolders;
  const visible = filterFiles(files, fileSearch, effectiveFolder, accessFilter, fileOrder, kindFilter);
  const activeFolderName = effectiveFolder !== allFolders && effectiveFolder !== unfiled
    ? effectiveFolder.slice("folder:".length) : "";
  const selectedIds = new Set(selectedFiles);
  const visibleIds = new Set(visible.map((file) => file.id));
  const selection = files.filter((file) => selectedIds.has(file.id));
  const hiddenSelected = selection.filter((file) => !visibleIds.has(file.id)).length;
  const visiblePending = visible.filter((file) => !selectedIds.has(file.id));
  const overSelectionLimit = selection.length + visiblePending.length > fileSelectionLimit;
  function selectVisibleFiles() {
    setSelectedFiles((ids) => {
      const current = new Set(ids);
      const combined = new Set([...files.filter((file) => current.has(file.id)).map((file) => file.id), ...visibleIds]);
      return combined.size <= fileSelectionLimit ? [...combined] : ids;
    });
  }
  const requestId = useRef(0),
    alive = useRef(true);
  const load = async (signal) => {
    const current = ++requestId.current;
    try {
      const rows = await api("/files", { signal });
      if (alive.current && !signal?.aborted && current === requestId.current) {
        setFiles(rows);
        setLoadError("");
      }
    } catch (e) {
      if (alive.current && !signal?.aborted && current === requestId.current) setLoadError(e.message);
    } finally {
      if (alive.current && !signal?.aborted && current === requestId.current) setFetching(false);
    }
  };
  useEffect(() => {
    alive.current = true;
    const controller = new AbortController();
    load(controller.signal);
    let timer;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (navigator.onLine !== false && document.visibilityState !== "hidden") load(controller.signal);
      }, 350);
    };
    live?.addEventListener("files", schedule);
    live?.addEventListener("resync", schedule);
    window.addEventListener("online",schedule);
    return () => {
      alive.current = false;
      requestId.current++;
      controller.abort();
      clearTimeout(timer);
      live?.removeEventListener("files",schedule);
      live?.removeEventListener("resync",schedule);
      window.removeEventListener("online",schedule);
    };
  }, [refresh,live]);
  const remove = async (file) => {
    if (!confirm(`Mover ${file.name} para a lixeira? Os vínculos com publicações e mensagens serão removidos.`)) return;
    try {
      await api(`/files/${file.id}`, { method: "DELETE" });
      await load();
      onFlash("Arquivo na lixeira.");
    } catch (e) {
      onFlash(e.message);
    }
  };
  return (
    <>
      <PageTitle kicker="SEU ESPAÇO" title="Arquivos">
        <div className="file-selection-actions">
          {(files.length > 0 || selecting) && <button type="button" className="secondary" onClick={() => {
            setSelecting((active) => !active);
            setSelectedFiles([]);
          }}>{selecting ? "Cancelar seleção" : "Selecionar arquivos"}</button>}
          {!selecting && <button className="secondary" onClick={() => setOrganizing({})}>Organizar</button>}
          {!selecting && <button className="primary" onClick={() => setOpen(true)}>＋ Enviar arquivos</button>}
        </div>
      </PageTitle>
      {selecting && <div className="file-selection-toolbar">
        <div role="status">
          {selection.length} de até {fileSelectionLimit} arquivos selecionados
          {hiddenSelected > 0 && <span className="file-selection-hidden">
            {hiddenSelected === 1 ? "1 arquivo selecionado fora do filtro." : `${hiddenSelected} arquivos selecionados fora do filtro.`}
          </span>}
        </div>
        <div className="file-selection-actions">
          <button type="button" className="secondary" disabled={!visiblePending.length || overSelectionLimit}
            onClick={selectVisibleFiles}>Selecionar visíveis</button>
          {hiddenSelected > 0 && <button type="button" className="secondary"
            onClick={() => setSelectedFiles((ids) => ids.filter((id) => visibleIds.has(id)))}>Desmarcar fora do filtro</button>}
          <button type="button" className="primary" disabled={!selection.length || !online}
            onClick={() => setMoving(selection)}>Mover selecionados</button>
        </div>
        {overSelectionLimit && <small>Refine os filtros ou desmarque arquivos para selecionar até {fileSelectionLimit}.</small>}
      </div>}
      <div className="file-library-filters">
        <label>Buscar nos meus arquivos
          <input type="search" placeholder="Nome, pasta ou tag…" value={fileSearch}
            onChange={(e) => changeFilter("query", e.target.value)} />
        </label>
        <label>Pasta
          <select value={effectiveFolder} onChange={(e) => changeFilter("folder", e.target.value)}>
            <option value={allFolders}>Todas as pastas</option>
            <option value={unfiled}>Sem pasta</option>
            {folders.map((name) => <option value={`folder:${name}`} key={name}>{name}</option>)}
          </select>
        </label>
        <label>Acesso
          <select value={accessFilter} onChange={(event) => changeFilter("access", event.target.value)}>
            <option value="all">Qualquer acesso</option>
            {Object.entries(fileAccessLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>Tipo de arquivo
          <select value={kindFilter} onChange={(event) => changeFilter("kind", event.target.value)}>
            <option value="all">Todos os tipos</option>
            {Object.entries(fileKindLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>Ordenar por
          <select value={fileOrder} onChange={(event) => changeFilter("order", event.target.value)}>
            <option value="recent">Mais recentes</option>
            <option value="name">Nome (A–Z)</option>
            <option value="size">Maior tamanho</option>
          </select>
        </label>
        {activeFolderName && !selecting && <button type="button" className="secondary" disabled={!online}
          onClick={() => setRenamingFolder({
            name: activeFolderName, count: files.filter((file) => folderName(file) === activeFolderName).length,
          })}>Renomear pasta</button>}
        {(fileSearch || effectiveFolder !== allFolders || accessFilter !== "all" || fileOrder !== "recent" || kindFilter !== "all") &&
          <button className="secondary" onClick={() => setFilters(defaultLibraryFilters)}>Limpar filtros</button>}
      </div>
      <div className="file-toolbar">
        <span role="status">{fetching ? "Carregando seus arquivos…" : `${visible.length} de ${files.length} arquivo(s)`}</span>
        <small>Até 50 MB por arquivo · público, seguidores ou privado</small>
      </div>
      {loadError && <div className="error" role="alert">{loadError} <button className="secondary"
        onClick={() => { setFetching(true); setLoadError(""); load(); }}>Tentar novamente</button></div>}
      <div className="file-grid">
        {visible.map((file) => (
          <div className="file-card card" key={file.id} data-selected={selecting && selectedIds.has(file.id)}>
            {selecting && <label className="file-selection-target">
              <input type="checkbox" aria-label={`Selecionar ${file.name}`} checked={selectedIds.has(file.id)}
                disabled={selection.length >= fileSelectionLimit && !selectedIds.has(file.id)}
                onChange={(event) => {
                  const checked = event.target.checked;
                  setSelectedFiles((ids) => {
                    if (!checked) return ids.filter((id) => id !== file.id);
                    const current = new Set(ids);
                    const fresh = files.filter((row) => current.has(row.id)).map((row) => row.id);
                    return fresh.length < fileSelectionLimit ? [...new Set([...fresh, file.id])] : ids;
                  });
                }} />
            </label>}
            <FileIcon file={file} />
            <div className="file-info">
              <b title={file.name}>{file.name}</b>
              <span>
                {fmtSize(file.size)} · {fileAccessLabels[file.visibility] || file.visibility}
              </span>
              <small>
                {file.folder || "Sem pasta"}
                {file.tags ? ` · ${file.tags}` : ""}
              </small>
            </div>
            {!selecting && <div className="file-actions">
              <button type="button" aria-label={`Mais opções de ${file.name}`} onClick={() => setOrganizing(file)}>···</button>
              {(file.type === "text/plain" || /^(image|video|audio)\//.test(file.type || "")) && file.previewUrl &&
                <button type="button" className="file-preview-button" aria-label={`Visualizar ${file.name}`}
                  onClick={() => setPreviewing(file)}>◉</button>}
              {file.visibility === "public" && <button className="file-share-button"
                aria-label={`Compartilhar ${file.name}`} onClick={() => setSharing(file)}>↗</button>}
              <button
                aria-label={`Baixar ${file.name}`}
                onClick={() =>
                  downloadFile(file).catch((e) => onFlash(e.message))
                }
              >
                ↓
              </button>
              <button
                aria-label={`Editar ${file.name}`}
                onClick={() => setEditing(file)}
              >
                ✎
              </button>
              <button
                aria-label={`Excluir ${file.name}`}
                onClick={() => remove(file)}
              >
                ×
              </button>
            </div>}
          </div>
        ))}
        {!visible.length && !fetching && !loadError && (
          <div className="empty">{files.length
            ? "Nenhum arquivo bate com estes filtros."
            : "Nenhum arquivo ainda. Envie o primeiro."}</div>
        )}
      </div>
      {organizing && <React.Suspense fallback={<Loading />}><LibraryPanel username={username} files={files} selected={organizing} fmtSize={fmtSize} load={load}
        Modal={Modal} onClose={() => setOrganizing(null)} onFolder={(name, names) => {
          setEmptyFolders(names);
          changeFilter("folder", "folder:" + name);
          setOrganizing(null);
        }} /></React.Suspense>}
      {open && (
        <UploadBatch Modal={Modal} fmtSize={fmtSize} online={online}
          initialFolder={effectiveFolder === allFolders ? "" : effectiveFolder.slice("folder:".length)}
          onClose={() => setOpen(false)}
          onUploaded={({ sent, remaining }) => {
            if (sent) load();
            if (!remaining) {
              setOpen(false);
              onFlash(sent === 1 ? "Arquivo enviado." : `${sent} arquivos enviados.`);
            }
          }}
        />
      )}{" "}
      {renamingFolder && <RenameFolder Modal={Modal} folder={renamingFolder.name}
        filesCount={renamingFolder.count} online={online} onClose={() => setRenamingFolder(null)}
        onRenamed={(destination) => {
          const source = renamingFolder.name;
          setEmptyFolders((rows) => rows.map((name) => name === source || name.startsWith(source + "/") ? destination + name.slice(source.length) : name));
          setFiles((rows) => rows.map((file) => folderName(file) === source ? { ...file, folder: destination } : file));
          changeFilter("folder", `folder:${destination}`);
          setRenamingFolder(null);
          onFlash("Pasta renomeada.");
          void load();
        }} />}
      {moving && <MoveFiles Modal={Modal} files={moving} folders={folders} online={online}
        onClose={() => setMoving(null)}
        onMoved={(destination) => {
          const ids = new Set(moving.map((file) => file.id));
          setFiles((rows) => rows.map((file) => ids.has(file.id) ? { ...file, folder: destination } : file));
          setMoving(null);
          setSelectedFiles([]);
          setSelecting(false);
          onFlash(ids.size === 1 ? "Arquivo movido." : `${ids.size} arquivos movidos.`);
          void load();
        }} />}
      {sharing && <FileShare Modal={Modal} key={sharing.id} file={sharing} onClose={() => setSharing(null)} />}
      {previewing && (previewing.type === "text/plain" ?
        <FileTextPreview key={previewing.id} file={previewing} Modal={Modal} onClose={() => setPreviewing(null)} />
      : previewing.type?.startsWith("audio/") ?
        <FileAudioPreview key={previewing.id} file={previewing} Modal={Modal} onClose={() => setPreviewing(null)} />
      : previewing.type?.startsWith("video/") ? createPortal(
        <Modal title="Prévia do vídeo" className="file-video-viewer" onClose={() => setPreviewing(null)}>
          <p className="file-video-name">{previewing.name}</p>
          <ProtectedVideo key={previewing.id} file={previewing} muted={false} loop={false} retry />
        </Modal>, document.body,
      ) : <ProtectedImage key={previewing.id} file={previewing} onClose={() => setPreviewing(null)} />)}
      {editing && (
        <EditFile
          onFlash={onFlash}
          file={editing}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            load();
            onFlash("Arquivo atualizado.");
          }}
        />
      )}
    </>
  );
}

function EditFile({ file, onClose, onDone, onFlash }) {
  const [f, setF] = useState(file),
    [busy, setBusy] = useState(false);
  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await api(`/files/${file.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: f.name,
          visibility: f.visibility,
          folder: f.folder,
          description: f.description,
          tags: f.tags,
        }),
      });
      onDone();
    } catch (e) {
      onFlash(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Personalizar arquivo" onClose={onClose}>
      <input
        maxLength={255}
        aria-label="Nome do arquivo"
        value={f.name}
        onChange={(e) =>
          setF({
            ...f,
            name: e.target.value,
          })
        }
      />
      <input
        placeholder="Pasta"
        value={f.folder}
        onChange={(e) =>
          setF({
            ...f,
            folder: e.target.value,
          })
        }
      />
      <input
        placeholder="Tags"
        value={f.tags}
        onChange={(e) =>
          setF({
            ...f,
            tags: e.target.value,
          })
        }
      />
      <textarea
        placeholder="Descrição"
        value={f.description}
        onChange={(e) =>
          setF({
            ...f,
            description: e.target.value,
          })
        }
      />
      <select
        value={f.visibility}
        onChange={(e) =>
          setF({
            ...f,
            visibility: e.target.value,
          })
        }
      >
        <option value="private">Somente eu</option>
        <option value="followers">Seguidores</option>
        <option value="public">Público</option>
      </select>
      <button
        disabled={busy || !f.name.trim()}
        className="primary full"
        onClick={save}
      >
        {busy ? "Salvando…" : "Salvar alterações"}
      </button>
    </Modal>
  );
}

export { Files, EditFile };
