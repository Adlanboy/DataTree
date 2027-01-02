import { useEffect, useState } from "react";
import { MediaInputError, useMediaLanguage } from "./media-english.js";
import { api, request } from "./api.js";

// Keep the previous preview protocol available for old servers and small chat
// attachments. Current library media always uses an authorized Range source.
export function useMediaSource(file, active, attempt) {
  const { t } = useMediaLanguage();
  const [source, setSource] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    setSource(null);
    setError("");
    if (!active) return;
    const controller = new AbortController();
    const { signal } = controller;
    let objectUrl, timer;
    async function open() {
      if (file.streamable) {
        const result = await api("/files/" + encodeURIComponent(file.id) + "/stream", {
          method: "POST", cache: "no-store", signal,
        });
        if (signal.aborted) return;
        setSource(result);
        timer = setTimeout(refresh, 5 * 60_000);
      } else {
        const response = await request(file.previewUrl, { signal, cache: "no-store" });
        if (Math.max(file.size || 0, Number(response.headers.get("Content-Length") || 0)) > 10 * 1024 ** 2)
          throw new MediaInputError("Servidor sem suporte a streaming. Baixe o arquivo para assistir.");
        const blob = await response.blob();
        if (signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setSource({ url: objectUrl });
      }
    }
    function refresh() {
      open().catch((e) => {
        if (signal.aborted) return;
        setError(e instanceof MediaInputError ? e : e.message);
        setSource(null);
      });
    }
    refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [file.id, file.previewUrl, file.streamable, file.size, active, attempt]);
  return { source, error: error instanceof MediaInputError ? t(error.message) : error, setError };
}

export function useNearViewport(ref, active) {
  const [near, setNear] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    if (!active || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: "320px" });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [active, ref]);
  return active && near;
}

export function usePoster(ref, file) {
  const [poster, setPoster] = useState("");
  const near = useNearViewport(ref, !!file);
  useEffect(() => {
    setPoster("");
    if (!near || !file) return;
    const controller = new AbortController();
    let url;
    request("/api/files/" + encodeURIComponent(file.id) + "/thumbnail", { signal: controller.signal })
      .then((response) => response.blob()).then((blob) => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setPoster(url);
      }).catch(() => {}); // The original remains playable without a worker.
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [near, file?.id]);
  return poster;
}
