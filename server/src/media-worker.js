import { execFile } from "node:child_process";
import { promises as fs, existsSync } from "node:fs";
import { promisify } from "node:util";
import path from "node:path";
import sharp from "sharp";

const run = promisify(execFile);
const image = /^image\/(jpeg|png|webp|avif|gif)$/;
const video = /^video\/(mp4|webm|quicktime)$/;

// A bounded queue avoids spawning an encoder per request. The only supported
// video demuxers are MOV/MP4 and Matroska/WebM. No network protocols.
export function createMediaWorker(db, uploadDir) {
  db.exec(`CREATE TABLE IF NOT EXISTS media_thumbnails (
    file_id TEXT PRIMARY KEY REFERENCES files(id) ON DELETE CASCADE, bytes BLOB NOT NULL
  )`);
  const ffmpeg = process.env.DATATREE_FFMPEG === "1";
  const pending = new Map();
  let tail = Promise.resolve();
  const enqueue = (key, task) => {
    if (pending.has(key)) return pending.get(key);
    if (pending.size >= 32) return Promise.reject(new Error("Fila de mídia cheia."));
    const job = tail.then(task).finally(() => pending.delete(key));
    pending.set(key, job);
    tail = job.catch(() => {});
    return job;
  };
  const variant = (id) => "compact-" + id + ".mp4";
  const absolute = (file) => path.join(uploadDir, file.stored_name);
  const active = db.prepare("SELECT 1 FROM files WHERE id=? AND stored_name=?");
  const coverTime = db.prepare("SELECT cover_second FROM video_settings WHERE file_id=?");
  const getTime = (file) => coverTime.get(file.id)?.cover_second ?? 0;
  const ffmpegArgs = (file) => [
    "-nostdin", "-hide_banner", "-loglevel", "error", "-max_alloc", "67108864",
    "-protocol_whitelist", "file", "-threads", "1",
    "-f", file.mime_type === "video/webm" ? "matroska" : "mov", "-i", absolute(file),
    "-map_metadata", "-1", "-map_chapters", "-1", "-threads", "1",
  ];
  const canRender = (file) => image.test(file.mime_type) || (ffmpeg && video.test(file.mime_type));
  const thumbnail = (file) => {
    const cached = db.prepare("SELECT bytes FROM media_thumbnails WHERE file_id=?").get(file.id);
    if (cached) return cached.bytes;
    const time = getTime(file);
    return enqueue("thumb:" + file.id + ":" + time, async () => {
      const bytes = image.test(file.mime_type)
        ? await sharp(absolute(file), { limitInputPixels: 32_000_000 }).rotate().resize(256, 256, { fit: "inside" }).jpeg().toBuffer()
        : (await run("ffmpeg", [...ffmpegArgs(file), "-ss", String(time), "-frames:v", "1", "-vf", "scale=320:320:force_original_aspect_ratio=decrease",
          "-f", "image2pipe", "-vcodec", "mjpeg", "pipe:1"], { timeout: 12_000, maxBuffer: 512 * 1024, encoding: "buffer" })).stdout;
      if (!bytes.length || !db.open || !active.get(file.id, file.stored_name) || getTime(file) !== time) return;
      db.prepare("INSERT OR REPLACE INTO media_thumbnails(file_id,bytes) VALUES (?,?)").run(file.id, bytes);
      return bytes;
    });
  };
  const prepare = (file) => {
    if (!canRender(file)) return;
    Promise.resolve(thumbnail(file)).catch(() => {});
    if (!ffmpeg || !video.test(file.mime_type)) return;
    enqueue("compact:" + file.id, async () => {
      const destination = path.join(uploadDir, variant(file.id));
      const tmp = destination + ".partial";
      try {
        await run("ffmpeg", [...ffmpegArgs(file), "-map", "0:v:0", "-map", "0:a:0?", "-vf",
          "scale=640:360:force_original_aspect_ratio=decrease:force_divisible_by=2", "-r", "24", "-c:v", "libx264",
          "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "29", "-c:a", "aac", "-b:a", "64k",
          "-movflags", "+faststart", "-fs", String(file.size_bytes + 1), "-f", "mp4", tmp], { timeout: 120_000 });
        const size = (await fs.stat(tmp)).size;
        if (size > 0 && size < file.size_bytes && db.open && active.get(file.id, file.stored_name)) await fs.rename(tmp, destination);
      } finally { await fs.rm(tmp, { force: true }); }
    }).catch(() => {});
  };
  return {
    thumbnail, prepare, canRender, variant, editing: ffmpeg,
    edit: (id,task) => enqueue("edit:" + id,task),
    hasVariant: (id) => ffmpeg && existsSync(path.join(uploadDir, variant(id))),
    resetCover(file) {
      db.prepare("DELETE FROM media_thumbnails WHERE file_id=?").run(file.id);
      Promise.resolve(thumbnail(file)).catch(() => {});
    },
    discard(id) { fs.rm(path.join(uploadDir, variant(id)), { force: true }).catch(() => {}); },
  };
}
