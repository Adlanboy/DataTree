import { plugins, saveDocument } from "./native-bridge.js";

export const token = () => localStorage.getItem("datatree_token");

export async function request(url: string, options: RequestInit = {}) {
  if (typeof url !== "string" || !url.startsWith("/api/") ||
      !new URL(url, window.location.origin).pathname.startsWith("/api/"))
    throw new Error("Endereço da API inválido.");
  const session = token();
  const language = document.documentElement.lang === "en" ? "en" : "pt-BR";
  const headers = new Headers(options.headers);
  if (!headers.has("Accept-Language")) headers.set("Accept-Language",language);
  if (session) headers.set("Authorization", `Bearer ${session}`);
  if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type"))
    headers.set("Content-Type", "application/json");
  const response = await fetch(url, { ...options, headers, redirect: "error" });
  if (!response.ok) {
    let payload: {code?:string; error?:string; reason?:string} = {};
    try { payload = (await response.json()) || {}; } catch { /* Some failures have no JSON body. */ }
    const restricted = response.status === 403 && ["ACCOUNT_BANNED", "ACCOUNT_SUSPENDED"].includes(payload.code ?? "");
    const fallback = language === "en" ? "Could not complete the request." : "Não foi possível concluir a solicitação.";
    const message = [payload.error || fallback, payload.reason].filter(Boolean).join(" ");
    if (
      (response.status === 401 || restricted) &&
      !url.startsWith("/api/auth/") &&
      session &&
      token() === session &&
      !options.signal?.aborted
    ) {
      localStorage.removeItem("datatree_token");
      window.dispatchEvent(new window.CustomEvent("datatree-session-expired", { detail: restricted ? message : "" }));
    }
    throw Object.assign(new Error(message), { status: response.status, code: payload.code });
  }
  return response;
}

export async function api<T = unknown>(path: string, options: RequestInit = {}): Promise<T | null> {
  const response = await request(`/api${path}`, options);
  return response.status === 204 ? null : response.json();
}

export async function downloadFile(file: {downloadUrl:string; name:string}, options?: RequestInit) {
  const response = await request(file.downloadUrl, options);
  const documents = plugins()?.DataTreeDocuments;
  if (documents) return saveDocument(documents, response, file.name, options?.signal);
  const contents = await response.blob();
  options?.signal?.throwIfAborted();
  const url = URL.createObjectURL(contents);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = file.name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
