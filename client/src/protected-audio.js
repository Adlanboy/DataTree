// Mono PCM16 at 12 kHz leaves room for the final recorder chunk under 256 KiB.
const rate = 12000;
export const protectedSeconds = 9;

export function voiceSamples(buffer) {
  const {length,numberOfChannels,sampleRate} = buffer;
  if (sampleRate !== rate || length < 1 || length > rate * (protectedSeconds + 1) ||
      ![1,2].includes(numberOfChannels)) throw new Error("Invalid recording");
  const bytes = new Uint8Array(44 + length * 2);
  const view = new DataView(bytes.buffer);
  const tag = (pos,value) => bytes.set(new TextEncoder().encode(value),pos);
  const word = (pos,value) => view.setUint16(pos,value,true);
  const size = (pos,value) => view.setUint32(pos,value,true);
  tag(0,"RIFF");
  size(4,bytes.length-8);
  tag(8,"WAVEfmt ");
  size(16,16);
  word(20,1);
  word(22,1);
  size(24,rate);
  size(28,rate*2);
  word(32,2);
  word(34,16);
  tag(36,"data");
  size(40,length*2);
  const left = buffer.getChannelData(0);
  const right = numberOfChannels === 2 && buffer.getChannelData(1);
  for (let i=0;i<length;i++) {
    const sample = right ? (left[i]+right[i])/2 : left[i];
    view.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,sample))*32767),true);
  }
  return bytes;
}

// Only MediaRecorder output generated in this window is decoded here.
export async function protectedVoice(recording) {
  if (!recording.size || recording.size > 1024*1024) throw new Error("Invalid capture");
  const context = new OfflineAudioContext(1,1,rate);
  const decoded = await context.decodeAudioData(await recording.arrayBuffer());
  return new File([voiceSamples(decoded)],"voz.wav",{type:"audio/wav"});
}
