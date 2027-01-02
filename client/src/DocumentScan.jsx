import React, {useEffect,useRef,useState} from "react";
import {useMediaLanguage} from "./media-english.js";

// The original stays on the device. Work from a single reduced, oriented bitmap.
async function decode(file) {
  if (file.size>20*1024*1024 || !/^image\/(jpeg|png|webp)$/i.test(file.type)) throw Error();
  const raw=await createImageBitmap(file);
  try {
    if (raw.width*raw.height>50_000_000) throw Error();
    const scale=Math.min(1,2000/Math.max(raw.width,raw.height));
    const width=Math.max(1,Math.round(raw.width*scale)), height=Math.max(1,Math.round(raw.height*scale));
    return await createImageBitmap(raw,{resizeWidth:width,resizeHeight:height,resizeQuality:"high"});
  } finally { raw.close(); }
}

function draw(canvas,image,rotation,margin,mono) {
  const w=Math.max(1,Math.round(image.width*(1-margin/50)));
  const h=Math.max(1,Math.round(image.height*(1-margin/50)));
  canvas.width=rotation%2 ? h : w;
  canvas.height=rotation%2 ? w : h;
  const ctx=canvas.getContext("2d");
  ctx.fillStyle="#fff";
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.translate(canvas.width/2,canvas.height/2);
  ctx.rotate(rotation*Math.PI/2);
  if (mono) ctx.filter="grayscale(1) contrast(1.4)";
  ctx.drawImage(image,-image.width/2,-image.height/2);
}

export default function DocumentScan({file,onCancel,onAdd}) {
  const {t}=useMediaLanguage();
  const [image,setImage]=useState(null), [error,setError]=useState("");
  const [rotation,setRotation]=useState(0), [margin,setMargin]=useState(0);
  const [mono,setMono]=useState(false), [saving,setSaving]=useState(false);
  const canvas=useRef(null), active=useRef(null);
  useEffect(()=>{
    const current=new AbortController();
    active.current=current;
    let picture;
    decode(file).then(result=>{
      if (current.signal.aborted) return result.close();
      picture=result;
      setImage(result);
    }).catch(()=>{
      if (!current.signal.aborted) setError("Não foi possível ler a foto. Use JPG, PNG ou WebP de até 20 MB.");
    });
    return ()=>{ current.abort(); picture?.close(); };
  },[file]);
  useEffect(()=>{
    if (image) {
      try { draw(canvas.current,image,rotation,margin,mono); }
      catch { setError("Não foi possível preparar a digitalização."); }
    }
  },[image,rotation,margin,mono]);
  function save() {
    setSaving(true);
    const {signal}=active.current;
    canvas.current.toBlob(blob=>{
      if (signal.aborted) return;
      if (!blob) { setError("Não foi possível preparar a digitalização."); setSaving(false); return; }
      onAdd(new File([blob],"documento-"+Date.now()+".jpg",{type:"image/jpeg"}));
    },"image/jpeg",0.92);
  }
  return <section className="scan-review">
    <h3>{t("Revisar digitalização")}</h3>
    {error ? <p role="alert">{t(error)}</p> : !image ? <p role="status">{t("Preparando imagem…")}</p> :
      <fieldset disabled={saving}>
        <canvas ref={canvas} role="img" aria-label={t("Prévia do documento")}/>
        <label>{t("Recortar bordas")} · {margin}%
          <input type="range" min="0" max="25" value={margin} onChange={e=>setMargin(Number(e.target.value))}/>
        </label>
        {typeof CanvasRenderingContext2D!=="undefined" && "filter" in CanvasRenderingContext2D.prototype &&
          <label className="check"><input type="checkbox" checked={mono} onChange={e=>setMono(e.target.checked)}/>
            {t("Realçar texto em preto e branco")}</label>}
        <div className="file-batch-controls">
          <button type="button" className="secondary" onClick={()=>setRotation(r=>(r+1)%4)}>{t("Girar 90°")}</button>
          <button type="button" className="primary" onClick={save}>{t("Adicionar ao envio")}</button>
        </div>
      </fieldset>}
    <button type="button" className="secondary" onClick={onCancel}>{t("Descartar digitalização")}</button>
  </section>;
}
