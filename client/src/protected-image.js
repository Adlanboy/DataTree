// Bound work before decoding a compressed photo. Reject animation rather than
// silently converting the first frame to a still image.
export class ProtectedImageError extends Error {}
const failed = () => { throw new ProtectedImageError("Use uma foto PNG ou JPEG estática de até 4 megapixels."); };

function bounds(bytes,png) {
  const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const check=(w,h)=>{
    if (!w || !h || w>8192 || h>8192 || w*h>4_000_000) failed();
  };
  if (png) {
    if (bytes.length<33 || data.getUint32(8)!==13 || data.getUint32(12)!==0x49484452) failed();
    check(data.getUint32(16),data.getUint32(20));
    for (let pos=33;pos+12<=bytes.length;) {
      const length=data.getUint32(pos);
      if (pos+12+length>bytes.length || data.getUint32(pos+4)===0x6163544c) failed(); // acTL
      if (data.getUint32(pos+4)===0x49444154) return; // IDAT
      pos+=length+12;
    }
    failed();
  }
  let pos=2;
  while (pos+4<=bytes.length && bytes[pos]===0xff) {
    while (bytes[pos]===0xff) pos++;
    const marker=bytes[pos++];
    if (pos+2>bytes.length || marker===0xda || marker===0xd9) failed();
    const length=data.getUint16(pos);
    if (length<2 || pos+length>bytes.length) failed();
    if ([0xc0,0xc1,0xc2].includes(marker)) {
      if (length<8) failed();
      check(data.getUint16(pos+5),data.getUint16(pos+3));
      return;
    }
    pos+=length;
  }
  failed();
}

// Only pixels go from the decoder to the encoder. The source EXIF, GPS,
// thumbnails and arbitrary trailing bytes are not included in the envelope.
export async function cleanProtectedImage(bytes, png, maximum) {
  bounds(bytes,png);
  const type=png ? "image/png" : "image/jpeg";
  const bitmap=await createImageBitmap(new Blob([bytes],{type}));
  const canvas=document.createElement("canvas");
  try {
    canvas.width=bitmap.width;
    canvas.height=bitmap.height;
    canvas.getContext("2d").drawImage(bitmap,0,0);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,type,0.94));
    if (!blob || blob.type!==type || !blob.size) failed();
    if (blob.size>maximum) throw new ProtectedImageError("A foto sem metadados excede 256 KiB. Reduza a imagem e tente novamente.");
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    bitmap.close();
    canvas.width=canvas.height=0;
  }
}
