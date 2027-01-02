import {test} from "node:test";
import assert from "node:assert/strict";
import {voiceSamples,protectedVoice} from "../protected-audio.js";

test("voz protegida usa WAV mono curto, sem campos adicionais nem distorção por excesso de amplitude",async()=>{
  const buffer={sampleRate:12000,length:4,numberOfChannels:2,
    getChannelData:n=>n ? [0,-3,1,-1] : [1,-1,2,1]};
  const bytes=voiceSamples(buffer);
  assert.equal(bytes.length,52);
  const header=new DataView(bytes.buffer);
  assert.equal(header.getUint32(4,true),bytes.length-8);
  assert.equal(header.getUint32(40,true),8);
  assert.equal(header.getUint32(28,true),24000);
  assert.deepEqual([44,46,48,50].map(i=>header.getInt16(i,true)),[16384,-32767,32767,0]);
  for(const invalid of [{length:120001},{length:0},{sampleRate:48000},{numberOfChannels:6}])
    assert.throws(()=>voiceSamples({...buffer,...invalid}));
  await assert.rejects(protectedVoice({size:1024*1024+1}),/Invalid capture/);
});
