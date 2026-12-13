import React, { useEffect, useRef, useState } from "react";
import { api } from "./api.js";

const stopMedia = (stream) => stream?.getTracks().forEach((track) => track.stop());
async function description(peer, data) {
  await peer.setLocalDescription(data);
  if (peer.iceGatheringState !== "complete") await new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      peer.removeEventListener("icegatheringstatechange", check);
      resolve();
    };
    function check() { if (peer.iceGatheringState === "complete") finish(); }
    const timer = setTimeout(finish, 4500);
    peer.addEventListener("icegatheringstatechange", check);
  });
  return peer.localDescription?.sdp;
}
const post = (url, data) => api(url, { method: "POST", body: JSON.stringify(data) });

export default function SpaceLive({ detail, onFlash, refresh }) {
  const [session, setSession] = useState(null);
  const [state, setState] = useState({ chat: [], viewers: 0 });
  const [sending, setSending] = useState(false);
  const video = useRef(null);
  const current = useRef(null);
  const route = "/spaces/" + detail.id + "/broadcast";
  const host = detail.mine;
  function leave(s, update = true) {
    if (!s || current.current !== s) return;
    current.current = null;
    clearTimeout(s.timer);
    for (const peer of s.peers.values()) peer.close();
    stopMedia(s.stream);
    if (s.lease) void s.sync({ leave: true }).catch(() => {});
    if (update) {
      setSession(null);
      setState({ chat: [], viewers: 0 });
      refresh();
    }
  }
  useEffect(() => {
    const hide = () => { if (document.hidden) leave(current.current); };
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      leave(current.current, false);
    };
  }, []);
  function attach(s, stream) {
    if (current.current !== s || !video.current) return;
    video.current.srcObject = stream;
    video.current.play().catch(() => {});
  }
  function fail(s, error) {
    if (current.current !== s) return;
    leave(s);
    onFlash(error.message || "A transmissão foi interrompida.");
  }
  function connection(s, id) {
    const peer = new RTCPeerConnection({ iceServers: s.iceServers });
    s.peers.set(id, peer);
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === "failed") {
        if (!host) fail(s, Error("Não foi possível estabelecer a conexão direta."));
        else peer.close();
      }
    };
    return peer;
  }
  async function answer(s, row) {
    const peer = connection(s, row.id);
    await peer.setRemoteDescription({ type: "offer", sdp: row.offer });
    for (const track of s.stream.getTracks()) peer.addTrack(track, s.stream);
    const reply = await description(peer, await peer.createAnswer());
    if (current.current === s && s.peers.has(row.id)) await s.sync({ peer: row.id, answer: reply });
  }
  async function poll(s) {
    if (current.current !== s) return;
    try {
      const update = await s.sync({});
      if (current.current !== s) return;
      setState({ chat: update.chat, viewers: update.viewers });
      if (host) {
        for (const [id, peer] of s.peers) if (!update.peers.some((row) => row.id === id)) {
          peer.close();
          s.peers.delete(id);
        }
        for (const row of update.peers) if (row.offer && !s.peers.has(row.id)) {
          void answer(s, row).catch(() => s.peers.get(row.id)?.close());
        }
      } else if (update.answer) {
        const peer = s.peers.get("host");
        if (!peer.remoteDescription) await peer.setRemoteDescription({ type: "answer", sdp: update.answer });
      }
      if (current.current === s) s.timer = setTimeout(() => poll(s), 2200);
    } catch (error) { fail(s, error); }
  }
  async function join() {
    if (current.current) return;
    const s = { peers: new Map() };
    current.current = s;
    setSession(s);
    try {
      if (host) {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true, video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 20 } },
        });
        if (current.current !== s) return stopMedia(stream);
        s.stream = stream;
        attach(s, stream);
        stream.getVideoTracks()[0].onended = () => leave(s);
      }
      Object.assign(s, await post(host ? route : route + "/" + detail.broadcast + "/join", { consent: true }));
      s.sync = (data) => post(route + "/" + s.id + "/sync", { lease: s.lease, ...data });
      if (current.current !== s) return void s.sync({ leave: true }).catch(() => {});
      if (!host) {
        const peer = connection(s, "host");
        peer.ontrack = (event) => attach(s, event.streams[0]);
        peer.addTransceiver("video", { direction: "recvonly" });
        peer.addTransceiver("audio", { direction: "recvonly" });
        const offer = await description(peer, await peer.createOffer());
        if (current.current !== s) return;
        await s.sync({ offer });
      }
      void poll(s);
    } catch (error) { fail(s, error); }
  }
  async function chat(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!session?.sync || sending) return;
    setSending(true);
    try {
      await session.sync({ chat: form.elements.message.value });
      form.reset();
    } catch (error) { onFlash(error.message); }
    finally { setSending(false); }
  }
  if (!detail.member || (!session && !host && !detail.broadcast)) return null;
  if (!session && host && detail.broadcast) return <small>Transmissão ativa em outra sessão.</small>;
  if (!window.RTCPeerConnection || (host && !navigator.mediaDevices?.getUserMedia))
    return <small>Transmissões exigem HTTPS e suporte a WebRTC.</small>;
  return <section className="card sp-stack">
    <h3>{session || detail.broadcast ? "Ao vivo" : "Transmitir ao vivo"}</h3>
    {!session ? <>
      <small>{host ? "Você enviará vídeo e áudio para até quatro participantes." : "Você receberá vídeo e áudio sem ativar a câmera."}
        {" "}A conexão direta pode revelar seu IP à outra pessoa. O chat desaparece ao encerrar.</small>
      <button className="secondary" onClick={join}>{host ? "Ativar câmera e transmitir" : "Assistir ao vivo"}</button>
    </> : <>
      <video ref={video} muted playsInline controls autoPlay style={{ width: "100%", maxHeight: "45vh" }}
        aria-label={host ? "Prévia da câmera" : "Vídeo ao vivo"} />
      <div className="sp-row">
        <button className="primary" onClick={() => leave(session)}>{host ? "Encerrar transmissão" : "Parar de assistir"}</button>
        <small>{state.viewers}/4 assistindo · mudar de aba encerra sua conexão.</small>
      </div>
      <div role="log" aria-label="Chat ao vivo" style={{ maxHeight: "28vh", overflowY: "auto" }}>
        {state.chat.map((row) => <p key={row.id}><b>@{row.username}</b> {row.text}</p>)}
      </div>
      <form className="sp-form" onSubmit={chat}>
        <label>Comentário ao vivo<input required name="message" maxLength={500} disabled={sending} /></label>
        <button className="secondary" disabled={!session.sync || sending}>Comentar ao vivo</button>
      </form>
    </>}
  </section>;
}
