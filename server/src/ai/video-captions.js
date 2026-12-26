import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { limiter } from "../security/transport.js";

const run = promisify(execFile);
const endpoint = "/api/assistant/video-captions";

function timecode(seconds) {
  return new Date(Math.round(seconds * 1000)).toISOString().slice(11,23);
}
export function toWebVtt(segments,duration=600) {
  if (!Number.isFinite(duration)||duration<=0||duration>600) throw Error("Duração inválida.");
  if (!Array.isArray(segments) || !segments.length || segments.length > 2000)
    throw new Error("A resposta não contém marcas de tempo.");
  let last = 0;
  const cues = segments.map(({ start, end, text }) => {
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < last || end - start < 0.001
        || end > 601 || typeof text !== "string" || !text.trim())
      throw new Error("Trecho de legenda inválido.");
    end=Math.min(end,duration);
    if(end-start<0.001) throw new Error("Trecho fora da faixa de áudio.");
    last = start;
    return timecode(start) + " --> " + timecode(end) + "\n" +
      text.replace(/[<>\u0000-\u001f]/g," ").replace(/\s+/g," ").trim();
  });
  const result = "WEBVTT\n\n" + cues.join("\n\n") + "\n";
  if (result.length > 100000) throw new Error("Legenda muito grande.");
  return result;
}

export function installAutomaticCaptions(app,{db,auth,provider,uploadDir,accounts,reserve,active}) {
  const available = process.env.DATATREE_FFMPEG === "1" && provider?.audio;
  const owned = db.prepare("SELECT stored_name,mime_type FROM files WHERE id=? AND owner_id=?");
  app.get(endpoint,auth,(_req,res) => {
    res.json({ enabled: !!available, provider: available ? provider.origin : undefined });
  });
  app.post(endpoint,auth,limiter(4,60000,(req) => req.user.id),async(req,res) => {
    if (!available) return res.status(503).json({ error:"Serviço de legendas indisponível." });
    const user = req.user.id;
    const { fileId, consent, provider: origin } = req.body || {};
    if (consent !== true || origin !== provider.origin)
      return res.status(403).json({ error:"Confirme o envio do áudio e o provedor." });
    const file = typeof fileId === "string" && owned.get(fileId,user);
    if (!file || !/^video\/(mp4|webm|quicktime)$/.test(file.mime_type) ||
        path.basename(file.stored_name) !== file.stored_name)
      return res.status(404).json({ error:"Escolha um vídeo da sua biblioteca." });
    if (active.has(user) || active.size >= 4)
      return res.status(429).json({ error:"Processamento ocupado. Aguarde um instante." });
    active.add(user);
    try {
      const { stdout,stderr } = await run("ffmpeg", ["-nostats","-progress","pipe:2","-nostdin","-hide_banner","-loglevel","error","-protocol_whitelist","file",
        "-threads","1","-f",file.mime_type === "video/webm" ? "matroska" : "mov",
        "-i",path.join(uploadDir,file.stored_name),"-t","600","-map","0:a:0","-map_metadata","-1","-vn",
        "-ac","1","-ar","16000","-c:a","libmp3lame","-b:a","64k","-f","mp3","pipe:1"],
        { encoding:"buffer",maxBuffer:8*1024*1024,timeout:30000 });
      const clocks=Array.from(stderr.toString("utf8").matchAll(/^out_time_us=(\d+)$/gm));
      const duration=Math.min(600,Number(clocks.at(-1)?.[1])/1000000);
      if (!stdout.length||!Number.isFinite(duration)||duration<=0) throw new Error("Sem áudio.");
      const stillAllowed = () => !res.destroyed && accounts.valid(req.user)
        && owned.get(fileId,user)?.stored_name === file.stored_name;
      if (!stillAllowed()) return res.sendStatus(403);
      if (!reserve.immediate(user,"video-captions")) return res.status(429).json({ error:"Cota de IA atingida." });
      const segments = await provider.videoCaptions(new Blob([stdout],{type:"audio/mpeg"}));
      if (!stillAllowed()) return res.sendStatus(403);
      res.json({ captions: toWebVtt(segments,duration) });
    } catch {
      res.status(503).json({ error:"Não foi possível gerar as legendas. Confira a faixa de áudio e o suporte do provedor a marcas de tempo." });
    } finally { active.delete(user); }
  });
}
