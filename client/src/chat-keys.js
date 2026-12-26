import {cleanProtectedImage} from "./protected-image.js";
// OpenPGP.js is lazy loaded. Private key material and passphrases stay in this
// client. Only the armored, passphrase-encrypted backup is persisted here.
const pgp = () => import("openpgp");
export const backupName = (me) => "dt:openpgp:v1:"+me;
export const pinName = (me,peer) => backupName(me)+":pin:"+peer;
export const normalize = (value) => value.toUpperCase().replace(/\s/g,"");

export async function generate(me,passphrase) {
  if (passphrase.length<14) throw new Error("Use uma frase secreta de pelo menos 14 caracteres.");
  const lib=await pgp();
  const result = await lib.generateKey({
    type:"ecc", curve:"curve25519",userIDs:[{name:"DataTree "+me}],passphrase,
  });
  return result.privateKey;
}

export async function unlock(armored,passphrase) {
  const lib=await pgp();
  const locked = await lib.readPrivateKey({armoredKey:armored});
  if (locked.isDecrypted() || !passphrase) throw new Error("Só é possível importar uma chave protegida por senha.");
  return lib.decryptKey({privateKey:locked,passphrase});
}

export async function fingerprint(armored) {
  const lib=await pgp();
  const key=await lib.readKey({armoredKey:armored});
  if (key.isPrivate()) throw new Error("Chave de contato inválida.");
  await key.verifyPrimaryKey();
  return normalize(key.getFingerprint());
}

// Re-encrypt a fresh copy through OpenPGP.js. The active signing key and
// the published public key are never replaced by this local operation.
export async function changePassphrase(armored,current,next,expected) {
  if (!expected || next.length<14 || current===next) throw new Error("Frase inválida.");
  const privateKey=await unlock(armored,current);
  const check=async key=>{
    if (await fingerprint(key.toPublic().armor())!==expected) throw new Error("Chave de outra conta.");
  };
  await check(privateKey);
  const lib=await pgp();
  const updated=(await lib.encryptKey({privateKey,passphrase:next})).armor();
  if (updated.length>32768) throw new Error("Arquivo de chave muito grande.");
  await check(await unlock(updated,next));
  return updated;
}

async function trusted(armored,pinned) {
  if (!pinned || await fingerprint(armored)!==pinned) throw new Error("A impressão da chave não confere.");
  const lib=await pgp();
  return lib.readKey({armoredKey:armored});
}

const maximum = 256 * 1024;
export function validProtectedFile(file) {
  return typeof file?.name==="string" && file.name.length<=120 &&
    /^[\p{L}\p{N}][\p{L}\p{N} _().-]*\.(txt|png|jpe?g|wav)$/iu.test(file.name) &&
    Number.isSafeInteger(file.size) && file.size>0 && file.size<=maximum;
}

function verifyFormat(file,data) {
  if (!validProtectedFile(file) || file.size!==data.length) throw Error("Tamanho inválido.");
  if (/\.txt$/i.test(file.name)) {
    const contents=new TextDecoder("utf-8",{fatal:true}).decode(data);
    if (contents.includes("\0") || contents.includes("-----BEGIN PGP PRIVATE KEY BLOCK-----")) throw Error("TXT inválido.");
    return;
  }
  if (/\.wav$/i.test(file.name)) {
    // Accept only a complete PCM16 RIFF file with no metadata or extra chunks.
    const view=new DataView(data.buffer,data.byteOffset,data.byteLength);
    const tag=(offset,value)=>Array.from(value).every((c,i)=>data[offset+i]===c.charCodeAt(0));
    const word=offset=>view.getUint16(offset,true);
    const size=offset=>view.getUint32(offset,true);
    if(data.length<46 || !tag(0,"RIFF") || !tag(8,"WAVEfmt ") || !tag(36,"data") ||
       size(4)!==data.length-8 || size(16)!==16 || word(20)!==1 || ![1,2].includes(word(22)) ||
       size(24)<8000 || size(24)>96000 || word(34)!==16 || word(32)!==word(22)*2 ||
       size(28)!==size(24)*word(32) || size(40)!==data.length-44 || size(40)%word(32))
      throw Error("Use WAV PCM de 16 bits sem metadados.");
    return;
  }
  const header=/\.png$/i.test(file.name) ? [137,80,78,71,13,10,26,10] : [255,216,255];
  if (!header.every((value,i)=>data[i]===value)) throw Error("Imagem inválida.");
}

async function sha256(armored) {
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(armored));
  return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join("");
}

function validateMessageBody(body) {
  if (!body || typeof body.sender !== "string" || !body.sender ||
      typeof body.recipient !== "string" || !body.recipient ||
      typeof body.nonce !== "string" || !/^[a-f0-9]{32}$/.test(body.nonce) ||
      typeof body.text !== "string" || body.text.length > 5000)
    throw new Error("Dados da mensagem protegida inválidos.");
  if (body.expiresAt !== undefined) {
    const deadline = typeof body.expiresAt === "string" ? Date.parse(body.expiresAt) : NaN;
    const remaining = deadline - Date.now();
    if (!Number.isFinite(deadline) || new Date(deadline).toISOString() !== body.expiresAt ||
        remaining <= 0 || remaining > 86400000)
      throw new Error("Prazo inválido ou expirado.");
  }
}

export async function seal(own,other,pinned,body,file=null) {
  validateMessageBody(body);
  const lib=await pgp();
  const key=await trusted(other,pinned);
  const options={
    signingKeys:own,
    encryptionKeys:own.getFingerprint()===key.getFingerprint() ? [key] : [key,own.toPublic()],
  };
  const result={nonce:body.nonce};
  if (body.expiresAt) result.expiresAt=body.expiresAt;
  if (file) {
    if (!validProtectedFile(file)) throw Error("Anexo inválido.");
    let binary=new Uint8Array(await file.arrayBuffer());
    verifyFormat(file,binary);
    if (/\.(?:png|jpe?g)$/i.test(file.name))
      binary=await cleanProtectedImage(binary,/\.png$/i.test(file.name),maximum);
    result.attachment=await lib.encrypt({...options,message:await lib.createMessage({binary})});
    // Authenticate the exact armored file in the same signed message as both
    // account IDs and nonce. No filename or digest is sent in cleartext.
    body={...body,file:{name:file.name,size:binary.length,sha256:await sha256(result.attachment)}};
  }
  result.ciphertext=await lib.encrypt({...options,message:await lib.createMessage({text:JSON.stringify(body)})});
  return result;
}

export async function readProtectedMessage(own,other,pinned,row,me) {
  const lib=await pgp();
  const key=await trusted(other,pinned);
  const message=await lib.readMessage({armoredMessage:row.sealed.ciphertext});
  const {data}=await lib.decrypt({
    message,decryptionKeys:own,expectSigned:true,
    verificationKeys:row.sender_id===me ? own.toPublic() : key,
    config:{maxDecompressedMessageSize:32768},
  });
  const body=JSON.parse(data);
  if ((body.expiresAt ?? null)!==(row.expires_at ?? null) ||
      (body.expiresAt != null && !(Date.parse(body.expiresAt)>Date.now())))
    throw new Error("O prazo da mensagem expirou ou foi alterado.");
  if (body.sender!==row.sender_id || body.recipient!==row.receiver_id ||
      body.nonce!==row.sealed.nonce || typeof body.text!=="string" || body.text.length>5000)
    throw new Error("A assinatura não corresponde a esta mensagem.");
  if (body.file && (!validProtectedFile(body.file) || typeof body.file.sha256!=="string" ||
      !/^[a-f0-9]{64}$/.test(body.file.sha256))) throw Error("Dados de anexo inválidos.");
  return {text:body.text,file:body.file};
}

export async function unseal(...args) {
  return (await readProtectedMessage(...args)).text;
}

export async function openProtectedFile(own,other,pinned,row,me,armored) {
  const {file}=await readProtectedMessage(own,other,pinned,row,me);
  if (!file || typeof armored!=="string" || armored.length>384*1024 || await sha256(armored)!==file.sha256)
    throw Error("O anexo não corresponde à mensagem.");
  const lib=await pgp();
  const {data}=await lib.decrypt({
    message:await lib.readMessage({armoredMessage:armored}),format:"binary",
    decryptionKeys:own,expectSigned:true,
    verificationKeys:row.sender_id===me ? own.toPublic() : await trusted(other,pinned),
    config:{maxDecompressedMessageSize:maximum+8192},
  });
  verifyFormat(file,data);
  return {name:file.name,data};
}
