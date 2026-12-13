import { request, token } from "./api.js";

const signals = new Set(["messages", "notifications", "inbox", "files"]);

// Only the foreground app needs the live stream or periodic reads.
function whileActive(start) {
  let stop = null;
  const update = () => {
    const active = document.visibilityState !== "hidden" && navigator.onLine !== false;
    if (active && !stop) stop = start();
    else if (!active && stop) {
      stop();
      stop = null;
    }
  };
  document.addEventListener("visibilitychange", update);
  window.addEventListener("online", update);
  window.addEventListener("offline", update);
  update();
  return () => {
    document.removeEventListener("visibilitychange", update);
    window.removeEventListener("online", update);
    window.removeEventListener("offline", update);
    stop?.();
  };
}

export function startLiveEvents(target) {
  return whileActive(() => connectLiveEvents(target));
}

export function refreshOnEvents(options) {
  return whileActive(() => runRefreshes(options));
}

function connectLiveEvents(target) {
  const controller = new AbortController();
  const { signal } = controller;
  let timer;
  let delay = 1000;
  const emit = (type) => target.dispatchEvent(new window.Event(type));

  async function connect() {
    try {
      const response = await request("/api/events", { signal, headers: { Accept: "text/event-stream" } });
      if (signal.aborted) return;
      if (!response.headers.get("content-type")?.includes("text/event-stream") || !response.body) return;
      const reader = response.body.getReader();
      try {
        delay = 1000;
        emit("resync");
        const decoder = new TextDecoder();
        let pending = "";
        while (!signal.aborted) {
          const frame = await reader.read();
          if (frame.done || signal.aborted) break;
          pending += decoder.decode(frame.value, { stream: true });
          let boundary;
          while ((boundary = pending.indexOf("\n\n")) >= 0) {
            const packet = pending.slice(0, boundary);
            pending = pending.slice(boundary + 2);
            const match = /^event: sync\ndata: (\w+)$/.exec(packet);
            if (match && signals.has(match[1])) emit(match[1]);
          }
          if (pending.length > 8192) break;
        }
      } finally {
        await reader.cancel().catch(() => {});
      }
    } catch (error) {
      if (signal.aborted || error.status === 401) return;
    }
    if (!signal.aborted) {
      timer = setTimeout(connect, delay);
      delay = Math.min(delay * 2, 20000);
    }
  }
  let socket;
  if (import.meta.env?.PROD && window.WebSocket && token() && !window.Capacitor?.isNativePlatform?.()) {
    const url = new URL("/api/live", window.location.href);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    socket = new WebSocket(url);
    const auth = token();
    socket.onopen = () => { if (!signal.aborted) socket.send(auth); };
    socket.onmessage = ({ data }) => {
      if (!signal.aborted && (signals.has(data) || data === "resync")) emit(data);
    };
    socket.onclose = () => { if (!signal.aborted) connect(); };
  } else connect();
  return () => {
    socket?.close();
    controller.abort();
    clearTimeout(timer);
  };
}

function runRefreshes({ target, type, interval, load }) {
  const controller = new AbortController();
  let running = false;
  let queued = false;
  const refresh = async (event) => {
    if (controller.signal.aborted) return;
    if (running) {
      if (event) queued = true;
      return;
    }
    running = true;
    try {
      do {
        queued = false;
        await load(controller.signal);
      } while (queued && !controller.signal.aborted);
    } finally {
      running = false;
    }
  };
  const events = [...new Set([type].flat().concat("resync"))];
  for (const event of events) target?.addEventListener(event, refresh);
  refresh();
  const timer = setInterval(refresh, interval);
  return () => {
    controller.abort();
    for (const event of events) target?.removeEventListener(event, refresh);
    clearInterval(timer);
  };
}
