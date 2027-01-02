import "./setup.js";
import { it } from "node:test";
import { expect } from "expect";
import { vi } from "./mocks.js";
import { api, request } from "../api.js";

it("sends the current token and omits JSON headers for multipart uploads", async () => {
  localStorage.setItem("datatree_token", "session");
  const fetch = vi
    .fn()
    .mockResolvedValue(
      new Response("{}", { headers: { "Content-Type": "application/json" } }),
    );
  vi.stubGlobal("fetch", fetch);
  const body = new FormData();
  await api("/files/upload", { method: "POST", body });
  const options = fetch.mock.calls[0][1];
  expect(options.headers.get("Authorization")).toBe("Bearer session");
  expect(options.headers.has("Content-Type")).toBe(false);
});
it("returns to login on expired sessions and propagates the error", async () => {
  localStorage.setItem("datatree_token", "expired");
  const listener = vi.fn();
  window.addEventListener("datatree-session-expired", listener, { once: true });
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "Sessão expirada" }), {
        status: 401,
      }),
    ),
  );
  await expect(api("/me")).rejects.toMatchObject({
    status: 401,
    message: "Sessão expirada",
  });
  expect(localStorage.getItem("datatree_token")).toBeNull();
  expect(listener).toHaveBeenCalledTimes(1);
});
it("does not log out a newer session when an old request fails", async () => {
  let resolve;
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    ),
  );
  localStorage.setItem("datatree_token", "old");
  const pending = api("/me");
  localStorage.setItem("datatree_token", "new");
  resolve(new Response("{}", { status: 401 }));
  await expect(pending).rejects.toMatchObject({ status: 401 });
  expect(localStorage.getItem("datatree_token")).toBe("new");
});
it("does not expire the session on login errors or server errors", async () => {
  localStorage.setItem("datatree_token", "session");
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response("{}", { status: 401 }))
    .mockResolvedValueOnce(new Response("Gateway error", { status: 502 }));
  vi.stubGlobal("fetch", fetch);
  await expect(
    api("/auth/login", { method: "POST", body: "{}" }),
  ).rejects.toMatchObject({ status: 401 });
  await expect(request("/api/files/file/download")).rejects.toMatchObject({
    status: 502,
  });
  expect(localStorage.getItem("datatree_token")).toBe("session");
});
it("handles successful empty responses", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(new Response(null, { status: 204 })),
  );
  await expect(api("/posts/post", { method: "DELETE" })).resolves.toBeNull();
});

it("ends a penalized session with its reason while preserving sessions on unrelated forbidden responses", async () => {
  localStorage.setItem("datatree_token", "penalized");
  const listener = vi.fn();
  window.addEventListener("datatree-session-expired", listener, { once: true });
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ error: "Sem permissão." }), { status: 403 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ error: "Acesso suspenso.", code: "ACCOUNT_SUSPENDED", reason: "Violação das regras" }), { status: 403 })));
  await expect(api("/moderation/users")).rejects.toMatchObject({ status: 403 });
  expect(localStorage.getItem("datatree_token")).toBe("penalized");
  await expect(api("/feed")).rejects.toMatchObject({ code: "ACCOUNT_SUSPENDED", message: "Acesso suspenso. Violação das regras" });
  expect(localStorage.getItem("datatree_token")).toBeNull();
  expect(listener.mock.calls[0][0].detail).toContain("Violação das regras");
});

it("sends the selected language, keeps the moderation reason intact and handles non-JSON failures",async()=>{
  const original=document.documentElement.lang;
  const languages=[];
  vi.stubGlobal("fetch",async (url,{headers})=>{
    languages.push(headers.get("Accept-Language"));
    if(languages.length!==1) return new Response(null,{status:502});
    return Response.json({error:"Account restricted.",reason:"Texto pessoal.",code:"RESTRICTED"},{status:403});
  });
  try {
    document.documentElement.lang="en";
    await expect(api("/me")).rejects.toMatchObject({status:403,code:"RESTRICTED",message:"Account restricted. Texto pessoal."});
    await expect(api("/me")).rejects.toMatchObject({message:"Could not complete the request."});
    document.documentElement.lang="pt-BR";
    await expect(api("/me")).rejects.toMatchObject({message:"Não foi possível concluir a solicitação."});
    expect(languages).toEqual(["en","en","pt-BR"]);
  } finally {document.documentElement.lang=original;}
});
