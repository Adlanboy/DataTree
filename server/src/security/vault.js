import { createCipheriv,createDecipheriv,randomBytes,hkdfSync } from 'node:crypto';
export function vault(secret) {
  const key = hkdfSync('sha256',secret,'datatree','private-fields-v1',32);
  return {
    seal(value,context) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm',key,iv);
      cipher.setAAD(Buffer.from(context));
      return Buffer.concat([iv,cipher.update(value,'utf8'),cipher.final(),cipher.getAuthTag()]).toString('base64');
    },
    open(value,context) {
      const data = Buffer.from(value,'base64');
      const cipher = createDecipheriv('aes-256-gcm',key,data.subarray(0,12));
      cipher.setAAD(Buffer.from(context));
      cipher.setAuthTag(data.subarray(-16));
      return Buffer.concat([cipher.update(data.subarray(12,-16)),cipher.final()]).toString();
    }
  };
}
