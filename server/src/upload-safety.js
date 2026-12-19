import { createHash } from "node:crypto";
import { createReadStream, promises as fs } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import sharp from "sharp";

const run = promisify(execFile);
const invalid = (message) => Object.assign(new Error(message), { status: 400 });
const formats = {
  "image/jpeg": "jpeg", "image/webp": "webp", "image/png": "png",
  "image/gif": "gif", "image/avif": "heif", "image/tiff": "tiff",
};
const aliases = new Map([
  ["image/jpg", "image/jpeg"], ["audio/x-wav", "audio/wav"], ["audio/wave", "audio/wav"],
  ["audio/x-flac", "audio/flac"], ["audio/x-m4a", "audio/mp4"], ["audio/mp3", "audio/mpeg"],
]);
export function checkName(name) {
  if (typeof name !== "string" || /[\\/\x00-\x1f\u202a-\u202e\u2066-\u2069]/u.test(name)
      || /\.(?:exe|msi|bat|cmd|com|scr|dll|lnk|ps1|vbs|jar|hta|apk|docm|xlsm|pptm)[. ]*$/i.test(name)) {
    throw invalid("Nome ou extensão de arquivo não permitidos.");
  }
}

function verifySignature(bytes, mime) {
  const head = bytes.toString("latin1");
  const iso = head.slice(4, 8) === "ftyp";
  const ebml = head.startsWith("\x1a\x45\xdf\xa3");
  const mp3 = bytes[0] === 255 && (bytes[1] & 224) === 224;
  if (/^(MZ|\x7fELF|#!|dex\n|\xfe\xed\xfa[\xce\xcf])/.test(head))
    throw invalid("Arquivos executáveis não são permitidos.");
  const signatures = {
    "audio/mp4": iso, "video/mp4": iso, "video/quicktime": iso,
    "video/webm": ebml, "audio/webm": ebml, "video/x-matroska": ebml,
    "audio/ogg": head.startsWith("OggS"), "video/ogg": head.startsWith("OggS"),
    "audio/wav": head.startsWith("RIFF") && head.slice(8, 12) === "WAVE",
    "video/x-msvideo": head.startsWith("RIFF") && head.slice(8, 12) === "AVI ",
    "audio/mpeg": head.startsWith("ID3") || mp3, "audio/aac": mp3,
    "audio/flac": head.startsWith("fLaC"),
    "application/pdf": head.startsWith("%PDF-"),
    "application/zip": head.startsWith("PK"),
    "image/svg+xml": /<svg[ >\r\n]/i.test(head),
  };
  if (signatures[mime] === false
      || (mime.startsWith("application/vnd.openxmlformats-") && !head.startsWith("PK"))
      || (mime.startsWith("text/") && bytes.includes(0))) {
    throw invalid("O conteúdo do arquivo não corresponde ao formato informado.");
  }
  // Unsupported media are still downloadable, but never interpreted as active content.
  return mime in signatures || mime in formats || !/^(audio|video|image)\//.test(mime)
    ? mime : "application/octet-stream";
}

async function sanitizeImage(file, type, gifHeader) {
  const tmp = file.path + ".clean";
  try {
    const options = { animated: true, limitInputPixels: 32_000_000, failOn: "error" };
    // libvips may retain a mapped GIF after toFile, blocking replacement on Windows.
    // Also cover GIFs declared as another image type. Multer caps inputs at 50 MiB.
    const input = process.platform === "win32" && gifHeader ? await fs.readFile(file.path) : file.path;
    const image = sharp(input, options);
    const meta = await image.metadata();
    if (meta.format !== formats[type] || (meta.pages || 1) > 300 ||
        meta.width * meta.height > 32_000_000) throw invalid("Imagem inválida.");
    // Never copy EXIF, GPS, XMP, embedded thumbnails or comments into the stored image.
    const output = meta.pages > 1 ? image : image.rotate();
    const result = await output.toFormat(type.slice(6), type === "image/png" ? {} : { quality: 92 }).toFile(tmp);
    if (result.size > 50 * 1024 ** 2) throw invalid("Imagem muito grande.");
    await fs.rename(tmp, file.path);
  } catch {
    await fs.rm(tmp, { force: true });
    throw invalid("Imagem inválida ou acima do limite de 32 megapixels.");
  }
}

export async function sha256File(path) {
  const sha256 = createHash("sha256");
  for await (const chunk of createReadStream(path)) sha256.update(chunk);
  return sha256.digest("hex");
}

let scans = 0;
export async function verifyUpload(file) {
  checkName(file.originalname);
  if (process.env.DATATREE_CLAMSCAN === "1") {
    // A signature database can be large. Limit memory pressure per API process.
    if (scans >= 2) throw invalid("Verificação de segurança ocupada. Tente novamente mais tarde.");
    scans++;
    try {
      const args = ["--no-summary", "--alert-exceeds-max=yes", "--max-filesize=50M", "--max-scansize=128M"];
      const database = process.env.DATATREE_CLAM_DATABASE;
      if (database) args.push("--database=" + database);
      await run("clamscan", [...args, "--", file.path], { timeout: 30_000, maxBuffer: 4096 });
    } catch (error) {
      throw invalid(error.code === 1 ? "O antivírus bloqueou o arquivo." :
        "Verificação de segurança indisponível. Tente novamente mais tarde.");
    } finally {
      scans--;
    }
  }
  const handle = await fs.open(file.path, "r");
  const bytes = Buffer.alloc(4096);
  let bytesRead;
  try { ({ bytesRead } = await handle.read(bytes, 0, bytes.length, 0)); }
  finally { await handle.close(); }
  const base = file.mimetype.split(";")[0].trim().toLowerCase();
  const mimetype = verifySignature(bytes.subarray(0, bytesRead), aliases.get(base) || base);
  if (formats[mimetype]) await sanitizeImage(file, mimetype, bytes.toString("ascii", 0, 3) === "GIF");
  return { mimetype, size: (await fs.stat(file.path)).size, sha256: await sha256File(file.path) };
}
