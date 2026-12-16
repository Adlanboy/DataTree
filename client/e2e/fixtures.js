import { expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

export async function account(request) {
  const username="dt"+randomUUID().slice(0,8);
  const result=await request.post("/api/auth/register",{data:{username,name:username,email:username+"@example.org",password:randomUUID()}});
  expect(result.status()).toBe(201);
  const {token,user}=await result.json();
  return {token,user,headers:{Authorization:"Bearer "+token}};
}

export function tone() {
  // Controlled PCM tone. A virtual microphone may supply silence between short beeps.
  const rate=16000, bytes=rate*2*3, wav=Buffer.alloc(44+bytes);
  wav.write("RIFF"); wav.writeUInt32LE(36+bytes,4); wav.write("WAVEfmt ",8);
  wav.writeUInt32LE(16,16); wav.writeUInt16LE(1,20); wav.writeUInt16LE(1,22);
  wav.writeUInt32LE(rate,24); wav.writeUInt32LE(rate*2,28); wav.writeUInt16LE(2,32);
  wav.writeUInt16LE(16,34); wav.write("data",36); wav.writeUInt32LE(bytes,40);
  for(let i=0;i<bytes/2;i++) wav.writeInt16LE(Math.round(16000*Math.sin(i*2*Math.PI*440/rate)),44+i*2);
  return wav;
}
