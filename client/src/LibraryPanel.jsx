import { MediaInputError, useMediaLanguage } from "./media-english.js";
import { SuggestText, ReviewText } from "./TextEdits.jsx";
import FileVersions from "./FileVersions.jsx";
import React, { useEffect, useState } from "react";
import { api, downloadFile, request } from "./api.js";
import DocumentPreview, { supportsOffice } from "./DocumentPreview.jsx";

function AutomaticCaptions({file,run}) {
  const { t } = useMediaLanguage();
  const [config,setConfig] = useState(null);
  const [consent,setConsent] = useState(false);
  const [draft,setDraft] = useState("");
  const route = "/assistant/video-captions";
  useEffect(() => {
    const controller = new AbortController();
    api(route,{signal:controller.signal}).then(setConfig).catch(() => {});
    return () => controller.abort();
  },[]);
  if (!config?.enabled) return null;
  return <details>
    <summary>{t("Gerar legendas com ROOT AI")}</summary>
    <label className="check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
      {t("Autorizo o envio do áudio dos primeiros 10 minutos de")} {file.name} {t("para")} {config.provider}.
    </label>
    <small>{t("Consome uma solicitação da cota de IA. Revise a transcrição antes de aplicá-la.")}</small>
    <button type="button" className="secondary" disabled={!consent} onClick={() => run(async () => {
      setConsent(false);
      const result = await send(route,{fileId:file.id,provider:config.provider,consent:true});
      setDraft(result.captions);
    })}>{t("Gerar transcrição com tempos")}</button>
    {draft && <>
      <label>{t("Revisar WebVTT")}<textarea value={draft} maxLength={100000} rows={8} onChange={(e) => setDraft(e.target.value)} /></label>
      <button type="button" className="secondary" onClick={() => run(async () => {
        await send("/files/" + file.id + "/captions", { captions: draft }, "PUT");
        setDraft("");
      }, "Legendas atualizadas.")}>{t("Aplicar e substituir legendas")}</button>
    </>}
  </details>;
}

function OfflineCopy({file,username,run}) {
  const { t } = useMediaLanguage();
  const [phrase,setPhrase] = useState("");
  const [repeat,setRepeat] = useState("");
  const ready = phrase.length >= 12 && phrase === repeat;
  function save() {
    const pass = phrase;
    setPhrase(""); setRepeat("");
    run(async () => {
      if (!navigator.serviceWorker?.controller) throw new MediaInputError("Reabra o DataTree após instalar o modo offline.");
      const store = await import(/* @vite-ignore */ new URL("/offline-store.js",window.location.origin).href);
      const response = await request(file.downloadUrl, {cache:"no-store"});
      await store.saveOffline(username,pass,file,await response.arrayBuffer());
    }, "Cópia salva neste dispositivo. Abra Arquivos offline para conferir.");
  }
  return <details>
    <summary>{t("Salvar neste dispositivo")}</summary>
    <p>{t("Até 10 MB. A cópia fica criptografada neste navegador após sair ou apagar a conta. Apague-a em Arquivos offline quando desejar. O navegador pode remover dados locais para liberar espaço.")}</p>
    <p>{t("Use uma frase exclusiva para @")}{username}{t(". Sem ela não há recuperação.")}</p>
    <label>{t("Frase offline")}
      <input type="password" autoComplete="new-password" value={phrase} minLength={12} placeholder={t("Pelo menos 12 caracteres")} onChange={(e) => setPhrase(e.target.value)} />
    </label>
    <label>{t("Repetir frase offline")}
      <input type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
    </label>
    <button className="secondary" type="button" disabled={!ready} onClick={save}>{t("Salvar cópia criptografada")}</button>
  </details>;
}

const editable = (file) => /^video\/(mp4|webm|quicktime)$/.test(file.type || "");
function VideoEditor({file,files,run}) {
  const { t } = useMediaLanguage();
  const [second,setSecond] = useState("");
  const [ranges,setRanges] = useState([{ start:0,seconds:5 },{ start:0,seconds:5 }]);
  const sources = [file.id,second].filter(Boolean);
  function change(index,key,value) {
    setRanges((rows) => rows.map((row,i) => i === index ? { ...row,[key]:value } : row));
  }
  return <details>
    <summary>{t("Recortar e juntar vídeos")}</summary>
    <p>{t("Escolha até 180 segundos por trecho. O resultado será um MP4 privado em 720p.")}</p>
    <label>{t("Segundo trecho")}
      <select value={second} onChange={(e) => setSecond(e.target.value)}>
        <option value="">{t("Apenas recortar")}</option>
        {files.filter(editable).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
      </select>
    </label>
    {sources.map((fileId,i) => <fieldset key={i}>
      <legend>{t("Trecho")} {i+1}</legend>
      <label>{t("Início em segundos")}
        <input type="number" min="0" step="0.1" value={ranges[i].start} onChange={(e) => change(i,"start",e.target.value)} />
      </label>
      <label>{t("Duração em segundos")}
        <input type="number" min="0.1" max="180" step="0.1" value={ranges[i].seconds} onChange={(e) => change(i,"seconds",e.target.value)} />
      </label>
    </fieldset>)}
    <button type="button" className="secondary" onClick={() => run(() => send("/library/video-edit", {
      clips:sources.map((fileId,i) => ({fileId,start:Number(ranges[i].start),seconds:Number(ranges[i].seconds)})),
    }), "Vídeo salvo na biblioteca.")}>{t("Gerar vídeo")}</button>
  </details>;
}

const send = (route, body, method = "POST") => api(route, { method, body: JSON.stringify(body) });
const extractable = /^(image\/(jpeg|png|webp)|text\/plain|application\/(pdf|vnd.openxmlformats-officedocument\.))/;

export default function LibraryPanel({ username: ownerUsername, files, fmtSize, load, Modal, onClose, selected, onFolder }) {
  const { t, locale } = useMediaLanguage();
  const [data, setData] = useState(null);
  const [folder, setFolder] = useState("");
  const [username, setUsername] = useState("");
  const [mode, setMode] = useState("read");
  const [query, setQuery] = useState("");
  const [result, setResult] = useState(null);
  const [preview, setPreview] = useState(null);
  const [versionRefresh,setVersionRefresh] = useState(0);
  const [revisions, setRevisions] = useState(null);
  const [selectedId, setSelectedId] = useState(selected?.id || "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [document, setDocument] = useState(false);
  const file = files.find((row) => row.id === selectedId);
  const current = "/library/" + encodeURIComponent(selectedId);

  useEffect(() => {
    const controller = new AbortController();
    api("/library", { signal: controller.signal }).then(setData).catch((e) => {
      if (!controller.signal.aborted) setError(e.message);
    });
    return () => controller.abort();
  }, []);

  async function run(task, message = "") {
    if (busy) return;
    setBusy(true); setNotice(""); setError("");
    try {
      await task();
      if (message) {
        setNotice(message);
        setData(await api("/library"));
        await load();
      }
    } catch (e) { setError(e instanceof MediaInputError ? e : e.message); }
    finally { setBusy(false); }
  }

  function select(id) {
    setSelectedId(id); setRevisions(null); setPreview(null); setError(""); setNotice("");
  }
  const favorite = data?.favorites.includes(selectedId);
  const supportsOffline = ownerUsername && navigator.serviceWorker && !window.Capacitor?.isNativePlatform?.() && window.isSecureContext;
  if (document && file) return <DocumentPreview key={file.id} file={file} Modal={Modal} onClose={() => setDocument(false)} />;
  return <Modal title={t("Organizar biblioteca")} onClose={onClose} busy={busy}>
    {error && <p role="alert" className="error">{error instanceof MediaInputError ? t(error.message) : error}</p>}
    {notice && <p role="status">{t(notice)}</p>}
    {busy && <p role="status">{t("Processando…")}</p>}
    {!data && !error && <p role="status">{t("Abrindo biblioteca…")}</p>}
    {data && <fieldset disabled={busy} className="library-tools">
      <div>
        <strong>{fmtSize(data.used)} {t("de")} {fmtSize(data.limit)} {t("em uso")}</strong>
        <progress value={data.used} max={data.limit} aria-label={t("Armazenamento utilizado")} />
        <small>{t("O espaço utilizado inclui versões, propostas enviadas e lixeira.")}</small>
      </div>
      {data.replicas && <details>
        <summary>{t("Cópias automáticas privadas")}</summary>
        <p>{data.replicas.provider || t("Destino indisponível")} · {data.replicas.ready} {t("salvas")} · {data.replicas.pending} {t("pendentes")} · {data.replicas.retrying} {t("em nova tentativa")}</p>
        {data.replicas.restored && <p>{t("Após a restauração, as cópias estão pausadas. Uma nova autorização cria cópias separadas. Gerencie as anteriores na instalação de origem.")}</p>}
        <p>{t("Ao ativar, você autoriza o envio dos arquivos atuais e futuros da sua biblioteca, incluindo anexos, para este provedor. Ao desativar, solicitamos a remoção das cópias.")}</p>
        <button type="button" className="secondary" disabled={!data.replicas.provider && !data.replicas.accepted}
          onClick={() => run(() => send("/library/replicas", { enabled: !data.replicas.accepted }, "PUT"), "Preferência de cópias atualizada.")}>
          {data.replicas.accepted ? t("Desativar e remover cópias") : t("Autorizar e ativar cópias")}
        </button>
        {file && data.replicas.enabled && <button type="button" className="secondary" onClick={() =>
          run(() => send(current + "/restore-replica", {}), "Cópia verificada e recuperada.")}>{t("Recuperar arquivo ausente")}</button>}
      </details>}
      <label>{t("Arquivo")}
        <select value={selectedId} onChange={(e) => select(e.target.value)}>
          <option value="">{t("Escolher arquivo")}</option>
          {files.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </label>
      {supportsOffline && <a href="/offline.html" className="secondary">{t("Arquivos offline")}</a>}
      {file && <>
        {supportsOffline && file.size <= 10 * 1024 ** 2 &&
          <OfflineCopy file={file} username={ownerUsername} run={run} key={file.id} />}
        <div className="library-row">
          <button className="secondary" aria-pressed={favorite} onClick={() => run(() =>
            send(current + "/favorite", { favorite: !favorite }, "PUT"), "Favoritos atualizados.")}>
            {favorite ? t("Remover dos favoritos") : t("Favoritar")}
          </button>
          <button className="secondary" onClick={() => run(async () =>
            setRevisions(await api(current + "/revisions")))}>{t("Histórico de metadados")}</button>
          {(file.type === "application/pdf" || supportsOffice(file)) &&
            <button className="secondary" onClick={() => setDocument(true)}>{supportsOffice(file) ? t("Ver documento") : t("Ver PDF")}</button>}
          {extractable.test(file.type) && <button className="secondary" onClick={() => run(async () =>
            setPreview((await send(current + "/extract", {})).text), "Índice atualizado.")}>{t("Ler e indexar texto")}</button>}
          {data.indexed?.includes(selectedId) && <button className="secondary" type="button" onClick={()=>run(async()=>{
            await api(current+"/index",{method:"DELETE"});
            setPreview(null);
            setResult(null);
          }, "Texto removido do índice. O arquivo foi mantido.")}>{t("Remover do índice")}</button>}
        </div>
        {preview !== null && <pre>{preview || t("Nenhum texto identificado.")}</pre>}
        {revisions && (revisions.length ? revisions.map((row) => <div key={row.id}>
          <small>{new Date(row.at).toLocaleString(locale)} · {row.name} · {row.tags} · {row.description}</small>
          <button className="secondary" onClick={() => run(async () => {
            await send(current + "/revisions/" + row.id, {});
            setRevisions(null);
          }, "Metadados restaurados.")}>{t("Restaurar")}</button>
        </div>) : <small>{t("Sem edições anteriores.")}</small>)}
        <FileVersions key={"versions:" + file.id + ":" + versionRefresh} file={file} files={files} fmtSize={fmtSize} run={run} />
        {data.videoEditing && editable(file) && <AutomaticCaptions key={"captions:" + file.id} file={file} run={run} />}
        {data.videoEditing && editable(file) && <VideoEditor key={file.id} file={file} files={files} run={run} />}
        {file.type?.startsWith("video/") && <label>{t("Legendas WebVTT")}
          <input type="file" accept=".vtt,text/vtt" onChange={(e) => {
            const selected = e.target.files?.[0];
            e.target.value = "";
            if (selected) run(async () => {
              if (selected.size > 300000) throw new MediaInputError("Arquivo de legendas muito grande.");
              await send("/files/" + file.id + "/captions", { captions: await selected.text() }, "PUT");
            }, "Legendas salvas.");
          }} />
        </label>}
      </>}
      <label>{t("Pasta de destino")}
        <input placeholder={t("Projetos/Design")} list="library-folders" maxLength={255} value={folder} onChange={(e) => setFolder(e.target.value)} />
      </label>
      <datalist id="library-folders">{data.folders.map((f) => <option key={f} value={f} />)}</datalist>
      <div className="library-row">
        <button className="secondary" disabled={!folder.trim()} onClick={() =>
          run(() => send("/library/folders", { folder }), "Pasta criada.")}>{t("Criar pasta")}</button>
        {file && [false,true].map((gzip) => <button className="secondary" key={String(gzip)} onClick={() =>
          run(() => send(current + "/copy", { folder, gzip }), "Cópia salva.")}>{gzip ? t("Compactar .gz") : t("Copiar arquivo")}</button>)}
      </div>
      <small>{t("Arquivos colocados em uma pasta compartilhada ficam disponíveis aos destinatários dela.")}</small>
      <details>
        <summary>{t("Pastas")} ({data.folders.length})</summary>
        <div className="library-row">{data.folders.map((f) => <button key={f} className="secondary" onClick={() => onFolder(f,data.folders)}>{f}</button>)}</div>
      </details>
      {["favorites","duplicates"].map((key) => <details key={key}>
        <summary>{key === "favorites" ? t("Favoritos") : t("Conteúdo duplicado")} ({data[key].length})</summary>
        <div className="library-row">{files.filter((f) => data[key].includes(f.id)).map((f) =>
          <button key={f.id} className="secondary" onClick={() => select(f.id)}>{f.name}</button>)}</div>
      </details>)}
      <details>
        <summary>{t("Buscar nos documentos indexados")}</summary>
        <small>{t("Use “Ler e indexar texto” em um documento para pesquisar no conteúdo.")}</small>
        <input type="search" aria-label={t("Texto no documento")} value={query} onChange={(e) => setQuery(e.target.value)} />
        <button className="secondary" disabled={!query.trim()} onClick={() => run(async () =>
          setResult(await send("/library/search", { query })))}>{t("Pesquisar conteúdo")}</button>
        {result?.length === 0 && <p>{t("Nenhum resultado.")}</p>}
        {result?.map((row) => <button key={row.id} className="secondary" onClick={() => select(row.id)}>{row.name}</button>)}
      </details>
      <details>
        <summary>{t("Compartilhar com uma pessoa")}</summary>
        <label>{t("Nome de usuário")}<input value={username} onChange={(e) => setUsername(e.target.value)} /></label>
        <label>{t("Acesso")}<select value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="read">{t("Baixar")}</option><option value="edit">{t("Baixar, editar a descrição e propor alterações em TXT")}</option>
        </select></label>
        <small>{t("A pasta inclui arquivos atuais e futuros no nível escolhido, sem subpastas.")}</small>
        <div className="library-row">
          {file && <button className="secondary" disabled={!username.trim()} onClick={() => run(() =>
            send("/library/grants", { username, mode, fileId: file.id }), "Acesso concedido.")}>{t("Liberar arquivo")}</button>}
          <button className="secondary" disabled={!data.folders.includes(folder) || !username.trim()} onClick={() => run(() =>
            send("/library/grants", { username, mode, folder }), "Pasta compartilhada.")}>{t("Liberar pasta")}</button>
        </div>
        {data.grants.map((grant) => <div key={grant.id} className="library-row">
          <span>@{grant.username} · {grant.name || grant.folder} · {grant.mode === "edit" ? t("Edição") : t("Leitura")}</span>
          <button className="secondary" onClick={() => run(() =>
            api("/library/grants/" + grant.id, { method: "DELETE" }), "Acesso revogado.")}>{t("Revogar")}</button>
        </div>)}
      </details>
      {data.edits?.length > 0 && <details>
        <summary>{t("Propostas de edição")} ({data.edits.length})</summary>
        {data.edits.map(row => <ReviewText key={row.id} row={row} run={run} onAccepted={id=>{
          select(id);
          setVersionRefresh(n=>n+1);
        }}/>)}
      </details>}
      <details>
        <summary>{t("Compartilhados comigo")} ({data.received.length})</summary>
        {data.received.map((f) => <div className="library-row" key={f.id}>
          <span>@{f.username} · {f.name} · {f.description}</span>
          <button className="secondary" onClick={() => run(() => downloadFile(f))}>{t("Baixar")}</button>
          {f.textEditable && <SuggestText file={f} run={run} />}
          {f.mode === "edit" && <button className="secondary" onClick={() => {
            const description = window.prompt(t("Descrição"), f.description);
            if (description !== null) run(() => send("/library/received/" + f.id, { description }, "PATCH"), "Descrição salva.");
          }}>{t("Editar descrição")}</button>}
        </div>)}
      </details>
      <details>
        <summary>{t("Lixeira")} ({data.trash.length})</summary>
        <small>{t("A restauração cria um arquivo privado sem vínculos anteriores.")}</small>
        {data.trash.map((row) => <div className="library-row" key={row.id}>
          <span>{row.name} · {fmtSize(row.size)}</span>
          <button className="secondary" onClick={() => run(() =>
            send("/library/trash/" + row.id + "/restore", {}), "Arquivo restaurado.")}>{t("Restaurar")}</button>
          <button className="secondary" onClick={() => {
            if (window.confirm(t("Apagar ") + row.name + t(" e todas as suas versões definitivamente?"))) run(() =>
              api("/library/trash/" + row.id, { method: "DELETE" }), "Arquivo removido da lixeira.");
          }}>{t("Apagar definitivamente")}</button>
        </div>)}
      </details>
    </fieldset>}
  </Modal>;
}
