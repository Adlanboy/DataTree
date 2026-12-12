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

async function trusted(armored,pinned) {
  if (!pinned || await fingerprint(armored)!==pinned) throw new Error("A impressão da chave não confere.");
  const lib=await pgp();
  return lib.readKey({armoredKey:armored});
}

export async function seal(own,other,pinned,body) {
  const lib=await pgp();
  const key=await trusted(other,pinned);
  const message=await lib.createMessage({text:JSON.stringify(body)});
  const ciphertext=await lib.encrypt({
    message, signingKeys:own,
    encryptionKeys:own.getFingerprint()===key.getFingerprint() ? [key] : [key,own.toPublic()],
  });
  return {ciphertext,nonce:body.nonce};
}

export async function unseal(own,other,pinned,row,me) {
  const lib=await pgp();
  const key=await trusted(other,pinned);
  const message=await lib.readMessage({armoredMessage:row.sealed.ciphertext});
  const {data}=await lib.decrypt({
    message,decryptionKeys:own,expectSigned:true,
    verificationKeys:row.sender_id===me ? own.toPublic() : key,
    config:{maxDecompressedMessageSize:32768},
  });
  const body=JSON.parse(data);
  if (body.sender!==row.sender_id || body.recipient!==row.receiver_id ||
      body.nonce!==row.sealed.nonce || typeof body.text!=="string" || body.text.length>5000)
    throw new Error("A assinatura não corresponde a esta mensagem.");
  return body.text;
}
