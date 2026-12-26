export class MediaRouteError extends Error {
  constructor() {
    super("A rede não disponibilizou uma rota de mídia. Verifique a conexão ou o serviço TURN.");
  }
}

// Both signalling protocols exchange SDP once and have no trickle ICE route.
// An empty candidate list cannot recover later, even if the network changes.
export async function gatherDescription(peer, description, timeout = 6000) {
  await peer.setLocalDescription(description);
  if (peer.iceGatheringState !== "complete") await new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      peer.removeEventListener("icegatheringstatechange", check);
      resolve();
    };
    function check() { if (peer.iceGatheringState === "complete") finish(); }
    const timer = setTimeout(finish, timeout);
    peer.addEventListener("icegatheringstatechange", check);
  });
  const sdp = peer.localDescription?.sdp;
  if (!sdp || !/^a=candidate:/m.test(sdp)) {
    throw new MediaRouteError();
  }
  return sdp;
}
