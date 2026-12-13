import React, { useEffect, useRef, useState } from "react";
import { api, downloadFile, request } from "./api.js";
import { usePoster } from "./media-stream.js";

export function FileIcon({ file }) {
  const ref = useRef(null);
  const preview = file.streamable !== undefined && /^(image\/(png|jpeg|gif|webp|avif)|video\/)/.test(file.type);
  const src = usePoster(ref, preview ? file : null);
  return <div className="file-icon" ref={ref}>{src ? <img alt="" src={src} /> :
    file.name.split(".").pop()?.slice(0, 4).toUpperCase()}</div>;
}

function DocumentPreview({ file, Modal, onClose }) {
  const [page, setPage] = useState(1);
  const [image, setImage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let url;
    setError(""); setImage("");
    request("/api/library/" + encodeURIComponent(file.id) + "/page/" + page, { signal: controller.signal })
      .then((response) => response.blob()).then((blob) => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setImage(url);
      }).catch((e) => { if (!controller.signal.aborted) setError(e.message); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [file.id, page]);
  return <Modal title="Prévia do PDF" className="library-pdf" onClose={onClose}>
    {error ? <p role="alert">{error}</p> : image ? <img src={image} alt={file.name + " · " + page} /> : <p role="status">Carregando…</p>}
    <div className="library-row">
      <button type="button" className="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Anterior</button>
      <span>Página {page}</span>
      <button type="button" className="secondary" disabled={!image || page >= 1000} onClick={() => setPage(page + 1)}>Próxima</button>
    </div>
  </Modal>;
}

function AutomaticCaptions({file,run}) {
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
    <summary>Gerar legendas com ROOT AI</summary>
    <label className="check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
      Autorizo o envio do áudio dos primeiros 10 minutos de {file.name} para {config.provider}.
    </label>
    <small>Consome uma solicitação da cota de IA. Revise a transcrição antes de aplicá-la.</small>
    <button type="button" className="secondary" disabled={!consent} onClick={() => run(async () => {
      setConsent(false);
      const result = await send(route,{fileId:file.id,provider:config.provider,consent:true});
      setDraft(result.captions);
    })}>Gerar transcrição com tempos</button>
    {draft && <>
      <label>Revisar WebVTT<textarea value={draft} maxLength={100000} rows={8} onChange={(e) => setDraft(e.target.value)} /></label>
      <button type="button" className="secondary" onClick={() => run(async () => {
        await send("/files/" + file.id + "/captions", { captions: draft }, "PUT");
        setDraft("");
      },"Legendas atualizadas.")}>Aplicar e substituir legendas</button>
    </>}
  </details>;
}

function OfflineCopy({file,username,run}) {
  const [phrase,setPhrase] = useState("");
  const [repeat,setRepeat] = useState("");
  const ready = phrase.length >= 12 && phrase === repeat;
  function save() {
    const pass = phrase;
    setPhrase(""); setRepeat("");
    run(async () => {
      if (!navigator.serviceWorker?.controller) throw new Error("Reabra o DataTree após instalar o modo offline.");
      const store = await import(/* @vite-ignore */ new URL("/offline-store.js",window.location.origin).href);
      const response = await request(file.downloadUrl, {cache:"no-store"});
      await store.saveOffline(username,pass,file,await response.arrayBuffer());
    },"Cópia salva neste dispositivo. Abra Arquivos offline para conferir.");
  }
  return <details>
    <summary>Salvar neste dispositivo</summary>
    <p>Até 10 MB. A cópia fica criptografada neste navegador após sair ou apagar a conta. Apague-a em Arquivos offline quando desejar. O navegador pode remover dados locais para liberar espaço.</p>
    <p>Use uma frase exclusiva para @{username}. Sem ela não há recuperação.</p>
    <label>Frase offline
      <input type="password" autoComplete="new-password" value={phrase} minLength={12} placeholder="Pelo menos 12 caracteres" onChange={(e) => setPhrase(e.target.value)} />
    </label>
    <label>Repetir frase offline
      <input type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
    </label>
    <button className="secondary" type="button" disabled={!ready} onClick={save}>Salvar cópia criptografada</button>
  </details>;
}

const editable = (file) => /^video\/(mp4|webm|quicktime)$/.test(file.type || "");
function VideoEditor({file,files,run}) {
  const [second,setSecond] = useState("");
  const [ranges,setRanges] = useState([{ start:0,seconds:5 },{ start:0,seconds:5 }]);
  const sources = [file.id,second].filter(Boolean);
  function change(index,key,value) {
    setRanges((rows) => rows.map((row,i) => i === index ? { ...row,[key]:value } : row));
  }
  return <details>
    <summary>Recortar e juntar vídeos</summary>
    <p>Escolha até 180 segundos por trecho. O resultado será um MP4 privado em 720p.</p>
    <label>Segundo trecho
      <select value={second} onChange={(e) => setSecond(e.target.value)}>
        <option value="">Apenas recortar</option>
        {files.filter(editable).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
      </select>
    </label>
    {sources.map((fileId,i) => <div key={i}>
      <strong>Trecho {i+1}</strong>
      <label>Início em segundos
        <input type="number" min="0" step="0.1" value={ranges[i].start} onChange={(e) => change(i,"start",e.target.value)} />
      </label>
      <label>Duração em segundos
        <input type="number" min="0.1" max="180" step="0.1" value={ranges[i].seconds} onChange={(e) => change(i,"seconds",e.target.value)} />
      </label>
    </div>)}
    <button type="button" className="secondary" onClick={() => run(() => send("/library/video-edit", {
      clips:sources.map((fileId,i) => ({fileId,start:Number(ranges[i].start),seconds:Number(ranges[i].seconds)})),
    }),"Vídeo salvo na biblioteca.")}>Gerar vídeo</button>
  </details>;
}

const send = (route, body, method = "POST") => api(route, { method, body: JSON.stringify(body) });
const extractable = /^(image\/(jpeg|png|webp)|text\/plain|application\/(pdf|vnd.openxmlformats-officedocument\.))/;

export default function LibraryPanel({ username: ownerUsername, files, fmtSize, load, Modal, onClose, selected, onFolder }) {
  const [data, setData] = useState(null);
  const [folder, setFolder] = useState("");
  const [username, setUsername] = useState("");
  const [mode, setMode] = useState("read");
  const [query, setQuery] = useState("");
  const [result, setResult] = useState(null);
  const [preview, setPreview] = useState(null);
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
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  function select(id) {
    setSelectedId(id); setRevisions(null); setPreview(null); setError(""); setNotice("");
  }
  const favorite = data?.favorites.includes(selectedId);
  if (document && file) return <DocumentPreview file={file} Modal={Modal} onClose={() => setDocument(false)} />;
  return <Modal title="Organizar biblioteca" onClose={onClose} busy={busy}>
    {error && <p role="alert" className="error">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {busy && <p role="status">Processando…</p>}
    {!data && !error && <p role="status">Abrindo biblioteca…</p>}
    {data && <fieldset disabled={busy} className="library-tools">
      <div>
        <strong>{fmtSize(data.used)} de {fmtSize(data.limit)} em uso</strong>
        <progress value={data.used} max={data.limit} aria-label="Armazenamento utilizado" />
        <small>O espaço utilizado inclui a lixeira.</small>
      </div>
      {data.replicas && <details>
        <summary>Cópias automáticas privadas</summary>
        <p>{data.replicas.provider || "Destino indisponível"} · {data.replicas.ready} salvas · {data.replicas.pending} pendentes · {data.replicas.retrying} em nova tentativa</p>
        <p>Ao ativar, você autoriza o envio dos arquivos atuais e futuros da sua biblioteca, incluindo anexos, para este provedor. Ao desativar, solicitamos a remoção das cópias.</p>
        <button type="button" className="secondary" onClick={() => run(() =>
          send("/library/replicas", { enabled: !data.replicas.accepted }, "PUT"), "Preferência de cópias atualizada.")}>
          {data.replicas.accepted ? "Desativar e remover cópias" : "Autorizar e ativar cópias"}
        </button>
        {file && data.replicas.enabled && <button type="button" className="secondary" onClick={() =>
          run(() => send(current + "/restore-replica", {}), "Cópia verificada e recuperada.")}>Recuperar arquivo ausente</button>}
      </details>}
      <label>Arquivo
        <select value={selectedId} onChange={(e) => select(e.target.value)}>
          <option value="">Escolher arquivo</option>
          {files.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </label>
      {ownerUsername && navigator.serviceWorker && <a href="/offline.html" className="secondary">Arquivos offline</a>}
      {file && <>
        {ownerUsername && navigator.serviceWorker && file.size <= 10 * 1024 ** 2 &&
          <OfflineCopy file={file} username={ownerUsername} run={run} key={file.id} />}
        <div className="library-row">
          <button className="secondary" aria-pressed={favorite} onClick={() => run(() =>
            send(current + "/favorite", { favorite: !favorite }, "PUT"), "Favoritos atualizados.")}>
            {favorite ? "Remover dos favoritos" : "Favoritar"}
          </button>
          <button className="secondary" onClick={() => run(async () =>
            setRevisions(await api(current + "/revisions")))}>Histórico de metadados</button>
          {file.type === "application/pdf" && <button className="secondary" onClick={() => setDocument(true)}>Ver PDF</button>}
          {extractable.test(file.type) && <button className="secondary" onClick={() => run(async () =>
            setPreview((await send(current + "/extract", {})).text))}>Ler e indexar texto</button>}
        </div>
        {preview !== null && <pre>{preview || "Nenhum texto identificado."}</pre>}
        {revisions && (revisions.length ? revisions.map((row) => <div key={row.id}>
          <small>{new Date(row.at).toLocaleString("pt-BR")} · {row.name} · {row.tags} · {row.description}</small>
          <button className="secondary" onClick={() => run(async () => {
            await send(current + "/revisions/" + row.id, {});
            setRevisions(null);
          }, "Metadados restaurados.")}>Restaurar</button>
        </div>) : <small>Sem edições anteriores.</small>)}
        {data.videoEditing && editable(file) && <AutomaticCaptions key={"captions:" + file.id} file={file} run={run} />}
        {data.videoEditing && editable(file) && <VideoEditor key={file.id} file={file} files={files} run={run} />}
        {file.type?.startsWith("video/") && <label>Legendas WebVTT
          <input type="file" accept=".vtt,text/vtt" onChange={(e) => {
            const selected = e.target.files?.[0];
            e.target.value = "";
            if (selected) run(async () => {
              if (selected.size > 300000) throw new Error("Arquivo de legendas muito grande.");
              await send("/files/" + file.id + "/captions", { captions: await selected.text() }, "PUT");
            }, "Legendas salvas.");
          }} />
        </label>}
      </>}
      <label>Pasta de destino
        <input placeholder="Projetos/Design" list="library-folders" maxLength={255} value={folder} onChange={(e) => setFolder(e.target.value)} />
      </label>
      <datalist id="library-folders">{data.folders.map((f) => <option key={f} value={f} />)}</datalist>
      <div className="library-row">
        <button className="secondary" disabled={!folder.trim()} onClick={() =>
          run(() => send("/library/folders", { folder }), "Pasta criada.")}>Criar pasta</button>
        {file && [false,true].map((gzip) => <button className="secondary" key={String(gzip)} onClick={() =>
          run(() => send(current + "/copy", { folder, gzip }), "Cópia salva.")}>{gzip ? "Compactar .gz" : "Copiar arquivo"}</button>)}
      </div>
      <small>Arquivos colocados em uma pasta compartilhada ficam disponíveis aos destinatários dela.</small>
      <details>
        <summary>Pastas ({data.folders.length})</summary>
        <div className="library-row">{data.folders.map((f) => <button key={f} className="secondary" onClick={() => onFolder(f,data.folders)}>{f}</button>)}</div>
      </details>
      {["favorites","duplicates"].map((key) => <details key={key}>
        <summary>{key === "favorites" ? "Favoritos" : "Conteúdo duplicado"} ({data[key].length})</summary>
        <div className="library-row">{files.filter((f) => data[key].includes(f.id)).map((f) =>
          <button key={f.id} className="secondary" onClick={() => select(f.id)}>{f.name}</button>)}</div>
      </details>)}
      <details>
        <summary>Buscar nos documentos indexados</summary>
        <small>Use “Ler e indexar texto” em um documento para pesquisar no conteúdo.</small>
        <input type="search" aria-label="Texto no documento" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button className="secondary" disabled={!query.trim()} onClick={() => run(async () =>
          setResult(await send("/library/search", { query })))}>Pesquisar conteúdo</button>
        {result?.length === 0 && <p>Nenhum resultado.</p>}
        {result?.map((row) => <button key={row.id} className="secondary" onClick={() => select(row.id)}>{row.name}</button>)}
      </details>
      <details>
        <summary>Compartilhar com uma pessoa</summary>
        <label>Nome de usuário<input value={username} onChange={(e) => setUsername(e.target.value)} /></label>
        <label>Acesso<select value={mode} onChange={(e) => setMode(e.target.value)}>
          <option value="read">Baixar</option><option value="edit">Baixar e editar a descrição</option>
        </select></label>
        <small>A pasta inclui arquivos atuais e futuros no nível escolhido, sem subpastas.</small>
        <div className="library-row">
          {file && <button className="secondary" disabled={!username.trim()} onClick={() => run(() =>
            send("/library/grants", { username, mode, fileId: file.id }), "Acesso concedido.")}>Liberar arquivo</button>}
          <button className="secondary" disabled={!data.folders.includes(folder) || !username.trim()} onClick={() => run(() =>
            send("/library/grants", { username, mode, folder }), "Pasta compartilhada.")}>Liberar pasta</button>
        </div>
        {data.grants.map((grant) => <div key={grant.id} className="library-row">
          <span>@{grant.username} · {grant.name || grant.folder} · {grant.mode === "edit" ? "Edição" : "Leitura"}</span>
          <button className="secondary" onClick={() => run(() =>
            api("/library/grants/" + grant.id, { method: "DELETE" }), "Acesso revogado.")}>Revogar</button>
        </div>)}
      </details>
      <details>
        <summary>Compartilhados comigo ({data.received.length})</summary>
        {data.received.map((f) => <div className="library-row" key={f.id}>
          <span>@{f.username} · {f.name} · {f.description}</span>
          <button className="secondary" onClick={() => run(() => downloadFile(f))}>Baixar</button>
          {f.mode === "edit" && <button className="secondary" onClick={() => {
            const description = window.prompt("Descrição", f.description);
            if (description !== null) run(() => send("/library/received/" + f.id, { description }, "PATCH"), "Descrição salva.");
          }}>Editar descrição</button>}
        </div>)}
      </details>
      <details>
        <summary>Lixeira ({data.trash.length})</summary>
        <small>A restauração cria um arquivo privado sem vínculos anteriores.</small>
        {data.trash.map((row) => <div className="library-row" key={row.id}>
          <span>{row.name} · {fmtSize(row.size)}</span>
          <button className="secondary" onClick={() => run(() =>
            send("/library/trash/" + row.id + "/restore", {}), "Arquivo restaurado.")}>Restaurar</button>
          <button className="secondary" onClick={() => {
            if (window.confirm("Apagar " + row.name + " definitivamente?")) run(() =>
              api("/library/trash/" + row.id, { method: "DELETE" }), "Arquivo removido da lixeira.");
          }}>Apagar definitivamente</button>
        </div>)}
      </details>
    </fieldset>}
  </Modal>;
}
