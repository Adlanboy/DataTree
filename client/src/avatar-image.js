const formats = new Set(["image/jpeg", "image/png", "image/webp"]);
export const isUploadedAvatar = (url) => /^\/api\/avatars\/[a-f0-9]{32}$/.test(url || "");

export async function croppedAvatar(file) {
  if (!formats.has(file.type)) throw new Error("Escolha uma foto JPG, PNG ou WebP.");
  if (file.size > 12 * 1024 * 1024) throw new Error("Escolha uma foto de até 12 MB.");
  const source = URL.createObjectURL(file);
  try {
    const photo = new Image();
    photo.src = source;
    await photo.decode();
    const size = Math.min(photo.naturalWidth, photo.naturalHeight);
    if (!size) throw new Error("Não foi possível ler a foto.");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(size, 384);
    const context = canvas.getContext("2d");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(photo, (photo.naturalWidth - size) / 2,
      (photo.naturalHeight - size) / 2, size, size, 0, 0, canvas.width, canvas.height);
    const jpeg = canvas.toDataURL("image/jpeg", 0.84);
    if (!jpeg.startsWith("data:image/jpeg;base64,") || jpeg.length > 349550) {
      throw new Error("Não foi possível preparar a foto. Tente uma imagem menor.");
    }
    return jpeg;
  } finally {
    URL.revokeObjectURL(source);
  }
}
