import test from "node:test";
import assert from "node:assert/strict";
import { gatherDescription } from "../rtc.js";

const candidate = "v=0\r\na=candidate:1 1 UDP 1677734911 127.0.0.1 5000 typ relay\r\n";
function connection(sdp) {
  return Object.assign(new EventTarget(), {
    iceGatheringState: "gathering",
    async setLocalDescription({ type }) { this.localDescription = { type, sdp }; },
  });
}

test("a oferta espera os candidatos que foram obtidos depois da descrição local", async () => {
  const peer = connection("v=0\r\n");
  const result = gatherDescription(peer, { type: "offer" });
  await new Promise((resolve) => setImmediate(resolve));
  peer.localDescription.sdp = candidate;
  peer.iceGatheringState = "complete";
  peer.dispatchEvent(new Event("icegatheringstatechange"));
  assert.equal(await result, candidate);
});

test("a resposta aproveita candidatos parciais ao expirar o prazo", async () => {
  assert.equal(await gatherDescription(connection(candidate), { type: "answer" }, 5), candidate);
});

test("não envia uma descrição sem rota de mídia", async () => {
  const peer = connection("v=0\r\n");
  await assert.rejects(gatherDescription(peer, { type: "offer" }, 5), /rota de mídia/);
  peer.iceGatheringState = "complete";
  await assert.rejects(gatherDescription(peer, { type: "answer" }), /rota de mídia/);
});
