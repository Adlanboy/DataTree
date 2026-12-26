import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { promises as fs } from "node:fs";
import path from "node:path";
import { sha256File } from "./upload-safety.js";

const run = promisify(execFile);
const maxBytes = 50 * 1024 ** 2;

export async function renderClips(inputs, destination) {
  const args = ["-nostdin","-hide_banner","-loglevel","error","-max_alloc","67108864"];
  const filters = [];
  const pairs = [];
  for (const [i,clip] of inputs.entries()) {
    const { file, start, seconds } = clip;
    const format = file.mime_type === "video/webm" ? "matroska" : "mov";
    const source = ["-protocol_whitelist","file","-f",format];
    const result = await run("ffprobe", ["-v","error",...source,"-show_entries","stream=codec_type",
      "-of","json",clip.path],{timeout:10_000,maxBuffer:64*1024});
    const streams = JSON.parse(result.stdout).streams;
    if (!streams?.some((stream) => stream.codec_type === "video")) throw new Error("Vídeo inválido.");
    args.push(...source,"-threads","1","-ss",String(start),"-t",String(seconds),"-i",clip.path);
    filters.push(`[${i}:v:0]setpts=PTS-STARTPTS,scale=1280:720:force_original_aspect_ratio=decrease:force_divisible_by=2,` +
      `pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=24,format=yuv420p[v${i}]`);
    const audio = streams.some((s) => s.codec_type === "audio")
      ? `[${i}:a:0]asetpts=PTS-STARTPTS,aresample=44100,aformat=channel_layouts=stereo`
      : `anullsrc=channel_layout=stereo:sample_rate=44100:duration=${seconds}`;
    filters.push(audio + `[a${i}]`);
    pairs.push(`[v${i}][a${i}]`);
  }
  filters.push(pairs.join("") + `concat=n=${inputs.length}:v=1:a=1[v][a]`);
  await run("ffmpeg", [...args,"-filter_complex_threads","1","-filter_complex",filters.join(";"),
    "-map","[v]","-map","[a]","-map_metadata","-1","-map_chapters","-1","-threads","1",
    "-c:v","libx264","-preset","veryfast","-crf","24","-c:a","aac","-b:a","96k","-movflags","+faststart",
    "-shortest","-fs",String(maxBytes + 1),"-f","mp4",destination], {timeout:120_000,maxBuffer:128*1024});
  const { size } = await fs.stat(destination);
  if (size < 256 || size > maxBytes) throw new Error("O resultado excede os limites.");
  const probe = await run("ffprobe",["-v","error","-select_streams","v:0","-show_entries",
    "stream=duration","-of","json",destination], {timeout:10000});
  if (!(Number(JSON.parse(probe.stdout).streams?.[0]?.duration) > 0)) throw new Error("Vídeo vazio.");
  return { size, sha256: await sha256File(destination) };
}

export function installVideoEditor(app,{ db, uploadDir, mediaWorker, invalid, insertFile, serializeFile, now, id }) {
  const ownVideo = db.prepare("SELECT * FROM files WHERE owner_id=? AND id=?");
  const waiting = new Set();
  app.post("/api/library/video-edit", async (req, res) => {
    if (!mediaWorker.editing) return res.status(503).json({ error:"Editor indisponível neste servidor." });
    const owner = req.user.id;
    const clips = req.body?.clips;
    if (!Array.isArray(clips) || !clips.length || clips.length > 2) throw invalid("Escolha um ou dois vídeos.");
    const inputs = clips.map((clip) => {
      const { fileId, start, seconds } = clip || {};
      if (typeof fileId !== "string" || !Number.isFinite(start) || start < 0 || start > 86400 ||
          !Number.isFinite(seconds) || seconds < 0.1 || seconds > 180) throw invalid("Intervalo inválido.");
      const file = ownVideo.get(owner,fileId);
      if (!file || !file.mime_type.startsWith("video/") || !mediaWorker.canRender(file)
        || path.basename(file.stored_name) !== file.stored_name) throw invalid("Vídeo indisponível.");
      return { file, path:path.join(uploadDir,file.stored_name),start,seconds };
    });
    if (waiting.has(owner) || waiting.size >= 4) return res.status(429).json({ error:"Editor ocupado. Tente em instantes." });
    const output = { id:id(), owner_id:owner, stored_name:id(), original_name:"Edição " + now().slice(0,10) + ".mp4",
      mime_type:"video/mp4", visibility:"private", folder:"", tags:"", description:"", created_at:now() };
    const destination = path.join(uploadDir,output.stored_name);
    waiting.add(owner);
    try {
      const rendered = await mediaWorker.edit(output.id, () => renderClips(inputs, destination));
      if (!inputs.every(({file}) => ownVideo.get(owner,file.id)?.stored_name === file.stored_name))
        throw invalid("Um dos arquivos foi removido.");
      output.size_bytes = rendered.size;
      output.sha256 = rendered.sha256;
      insertFile.immediate(output);
    } catch (error) {
      await fs.rm(destination,{force:true});
      if (error.status === 400) throw error;
      return res.status(422).json({ error:"Não foi possível gerar o recorte. Confira os intervalos, o formato e o limite de 50 MB." });
    } finally { waiting.delete(owner); }
    mediaWorker.prepare(output);
    res.status(201).json(serializeFile(output));
  });
}
