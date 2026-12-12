import React, { useEffect, useRef, useState } from "react";
import { api } from "./api.js";
import { refreshOnEvents } from "./live.js";

const stop = (stream) => stream?.getTracks().forEach((track) => track.stop());
async function gather(peer, description) {
  await peer.setLocalDescription(description);
  if (peer.iceGatheringState !== "complete") {
    await new Promise((resolve) => {
      const done = () => {
        clearTimeout(timeout);
        peer.removeEventListener("icegatheringstatechange",check);
        resolve();
      };
      const check = () => { if (peer.iceGatheringState === "complete") done(); };
      const timeout = setTimeout(done,6000);
      peer.addEventListener("icegatheringstatechange",check);
    });
  }
  return peer.localDescription?.sdp;
}

export default function ChatCall({ live, invite, onClose, onFlash, Modal }) {
  const [call,setCall] = useState(null);
  const [busy,setBusy] = useState(false), [connected,setConnected] = useState(false);
  const [muted,setMuted] = useState(false), [sharing,setSharing] = useState(false);
  const connection = useRef(null), media = useRef(null), screen = useRef(null);
  const remote = useRef(null), local = useRef(null), pending = useRef(false);
  const localCall = useRef(null), active = useRef(true), generation = useRef(0);
  const supported = !!(window.RTCPeerConnection && navigator.mediaDevices?.getUserMedia);
  const state = call || invite;
  const video = state?.kind === "video";
  const send = (id, action, body) => api("/calls/"+encodeURIComponent(id)+"/"+action,{
    method:"POST",body:body ? JSON.stringify(body) : undefined,
  });
  function clear() {
    generation.current++;
    connection.current?.close();
    connection.current = null;
    stop(screen.current);
    stop(media.current);
    screen.current = media.current = localCall.current = null;
    if (active.current) {
      setCall(null); setConnected(false); setMuted(false); setSharing(false); setBusy(false);
      onClose();
    }
  }
  function close() {
    const id = localCall.current || call?.id;
    clear();
    if (id) void send(id,"end").catch(() => {});
  }
  function fail(message) { close(); onFlash(message); }
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      if (localCall.current) void send(localCall.current,"end").catch(() => {});
      clear();
    };
  },[]);
  useEffect(() => refreshOnEvents({ target:live, type:"messages", interval:10000, load:async (signal) => {
    if (pending.current || !supported) return;
    const attempt = generation.current;
    try {
      const result = await api("/calls",{signal});
      if (signal.aborted || attempt !== generation.current) return;
      if (localCall.current && result?.id !== localCall.current) { clear(); return; }
      if (result?.id && (result.id === localCall.current || (result.incoming && !result.accepted))) setCall(result);
      else if (!localCall.current) setCall(null);
    } catch { /* A temporary interruption should not terminate the media stream. */ }
  }}),[live,supported]);
  async function begin() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    const attempt = ++generation.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio:true,video:video ? {width:640,height:360} : false});
      if (attempt !== generation.current) return stop(stream);
      media.current = stream;
      const accepted = call ? await send(call.id,"accept")
        : await api("/calls",{method:"POST",body:JSON.stringify({to:invite.peer.id,kind:invite.kind})});
      if (attempt !== generation.current) return void send(accepted.id,"end").catch(() => {});
      generation.current++;
      localCall.current = accepted.id;
      setCall(accepted);
      onClose();
    } catch (error) {
      if (attempt === generation.current) fail(error.message || "Câmera ou microfone indisponível.");
    } finally {
      pending.current = false;
      if (active.current) setBusy(false);
    }
  }
  useEffect(() => {
    if (!call?.accepted || !media.current) return;
    async function connect() {
      if (!connection.current) {
        const peer = new window.RTCPeerConnection({iceServers:call.iceServers});
        connection.current = peer;
        for (const track of media.current.getTracks()) peer.addTrack(track,media.current);
        if (local.current) local.current.srcObject = media.current;
        peer.ontrack = (event) => {
          if (remote.current && peer === connection.current) remote.current.srcObject = event.streams[0];
        };
        peer.onconnectionstatechange = () => {
          if (peer !== connection.current) return;
          setConnected(peer.connectionState === "connected");
          if (peer.connectionState === "failed") fail("Não foi possível conectar os dispositivos. Verifique a rede.");
        };
        if (!call.incoming) {
          const sdp = await gather(peer, await peer.createOffer());
          if (peer === connection.current) await send(call.id,"offer",{sdp});
        }
      }
      const peer = connection.current;
      if (peer && call.description && !peer.remoteDescription) {
        await peer.setRemoteDescription(call.description);
        if (call.incoming) {
          const sdp = await gather(peer, await peer.createAnswer());
          if (peer === connection.current) await send(call.id,"answer",{sdp});
        }
      }
    }
    connect().catch(() => {
      if (localCall.current === call.id) fail("Não foi possível negociar a chamada.");
    });
  },[call?.id,call?.accepted,call?.description?.sdp]);
  async function toggleScreen() {
    const peer = connection.current;
    const track = peer.getSenders().find((sender) => sender.track?.kind === "video");
    const camera = media.current.getVideoTracks()[0];
    try {
      if (screen.current) {
        await track.replaceTrack(camera);
        stop(screen.current);
        screen.current=null;
        setSharing(false);
        if (local.current) local.current.srcObject=media.current;
      } else {
        const stream = await navigator.mediaDevices.getDisplayMedia({ video:true });
        if (connection.current !== peer) return stop(stream);
        screen.current=stream;
        await track.replaceTrack(stream.getVideoTracks()[0]);
        stream.getVideoTracks()[0].onended = () => { if (screen.current === stream) void toggleScreen(); };
        setSharing(true);
        if (local.current) local.current.srcObject=stream;
      }
    } catch {
      stop(screen.current);
      screen.current=null;
      setSharing(false);
      onFlash("Compartilhamento de tela indisponível.");
    }
  }
  if (!state) return null;
  return <Modal title={video ? "Videochamada" : "Chamada de voz"} className="chat-studio" onClose={close}>
    <strong>@{state.peer.username}</strong>
    {!supported ? <p role="alert">WebRTC requer HTTPS, microfone e um navegador compatível.</p> :
      localCall.current ? <>
        <p role="status">{connected ? "Em chamada" : call?.accepted ? "Conectando…" : "Chamando…"}</p>
        <video playsInline autoPlay controls ref={remote} aria-label="Contato" />
        {video && <video playsInline autoPlay muted ref={local} aria-label="Minha câmera" />}
        <div className="chat-tool-row">
          <button className="secondary" type="button" onClick={() => {
            media.current.getAudioTracks().forEach((track) => track.enabled = muted);
            setMuted(!muted);
          }}>{muted ? "Ativar microfone" : "Silenciar microfone"}</button>
          {connected && video && navigator.mediaDevices.getDisplayMedia && <button className="secondary"
            type="button" onClick={toggleScreen}>{sharing ? "Parar compartilhamento" : "Compartilhar tela"}</button>}
        </div>
      </> : <>
        <p>A chamada usa conexão direta. Seu endereço de rede pode ficar visível para a outra pessoa.
          {video ? " A câmera e o microfone serão usados." : " O microfone será usado."}</p>
        <button type="button" className="primary" disabled={busy} onClick={begin}>{call ? "Aceitar" : "Ligar"}</button>
      </>}
    <button type="button" className="secondary" onClick={close}>{localCall.current ? "Desligar" : "Cancelar"}</button>
  </Modal>;
}
