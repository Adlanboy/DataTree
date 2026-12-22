import React from "react";
import "./setup.js";
import {LocaleProvider, LanguagePicker} from "../Locale.jsx";
import { describe, it, beforeEach } from "node:test";
import { expect } from "expect";
import { vi } from "./mocks.js";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
  act,
} from "@testing-library/react";

const api = vi.fn(),
  request = vi.fn();
import {
  Messages,
  Root,
  EditFile,
  Files,
  Post,
  ProtectedImage,
  MapView,
  Videos,
  Moderation,
} from "../main.jsx";

const currentUser = {
  id: "me",
  name: "Eu",
  username: "me",
  email: "me@example.com",
  publicProfile: true,
  showOnMap: false,
  followers: 0,
  following: 0,
};
const alice = { id: "alice", name: "Alice", username: "alice" };
const bruno = { id: "bruno", name: "Bruno", username: "bruno" };
const message = (id, text) => ({
  id,
  text,
  sender_id: "alice",
  created_at: "2026-01-01T12:00:00Z",
});
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};
beforeEach(() => {
  api.mockReset();
  request.mockReset();
  api.mockImplementation(async () => []);
  vi.stubGlobal("fetch", async (url, options) => {
    if (url.endsWith("/preview")) return request(url, options);
    const data = await api(url.replace(/^\/api/, ""), options);
    return new Response(JSON.stringify(data ?? {}), {
      headers: { "Content-Type": "application/json" },
    });
  });
});

describe("messages", () => {
  it("translates preview labels without changing matching user messages or legacy rows", async () => {
    const rows = ["text","attachment","sealed","removed",undefined].map((lastKind,i) => ({
      id:String(i),name:"Pessoa "+i,username:"contato"+i,lastKind,lastText:"Mensagem removida",
    }));
    api.mockImplementation(async route => route==="/conversations" ? rows : []);
    render(<LocaleProvider><LanguagePicker/><Messages user={currentUser} onFlash={vi.fn()} /></LocaleProvider>);
    await screen.findByText("Enviou um anexo");
    fireEvent.change(screen.getByLabelText("Idioma"),{target:{value:"en"}});
    expect(screen.getAllByText("Mensagem removida")).toHaveLength(2);
    for (const label of ["Message removed","Sent an attachment","Encrypted message"]) expect(screen.getByText(label)).toBeTruthy();
  });
  it("switches between the mobile conversation list and thread without losing the current draft", async () => {
    api.mockImplementation(async (route) => route === "/conversations" ? [alice] : []);
    const { container } = render(<Messages user={currentUser} onFlash={vi.fn()} />);
    const layout = container.querySelector(".messages");
    const conversation = await screen.findByRole("button", { name: /Alice/ });
    expect(layout.dataset.mobilePane).toBe("list");
    fireEvent.click(conversation);
    expect(layout.dataset.mobilePane).toBe("thread");
    fireEvent.change(screen.getByRole("textbox", { name: "Escreva uma mensagem" }), { target: { value: "Rascunho" } });
    fireEvent.click(screen.getByRole("button", { name: "Voltar para conversas" }));
    expect(layout.dataset.mobilePane).toBe("list");
    fireEvent.click(conversation);
    expect(layout.dataset.mobilePane).toBe("thread");
    expect(screen.getByRole("textbox", { name: "Escreva uma mensagem" }).value).toBe("Rascunho");
  });

  it("opens without a contact and loads the initial conversation", async () => {
    api.mockImplementation(async (route) =>
      route === "/conversations"
        ? [alice]
        : route === "/messages/alice"
          ? [message("first", "Olá Alice")]
          : [],
    );
    const { rerender } = render(
      <Messages user={currentUser} onFlash={vi.fn()} />,
    );
    expect(
      screen.getByText(
        "Escolha uma conversa ou inicie uma pelo perfil de alguém.",
      ),
    ).toBeTruthy();
    rerender(
      <Messages
        user={currentUser}
        initialContact={alice}
        onContactHandled={vi.fn()}
        onFlash={vi.fn()}
      />,
    );
    expect(await screen.findByText("Olá Alice")).toBeTruthy();
  });

  it("ignores delayed messages after switching contacts", async () => {
    const pendingA = deferred(),
      pendingB = deferred();
    api.mockImplementation((route) =>
      route === "/messages/alice"
        ? pendingA.promise
        : route === "/messages/bruno"
          ? pendingB.promise
          : Promise.resolve([alice, bruno]),
    );
    const props = {
      user: currentUser,
      onFlash: vi.fn(),
      onContactHandled: vi.fn(),
    };
    const { rerender } = render(<Messages {...props} initialContact={alice} />);
    rerender(<Messages {...props} initialContact={bruno} />);
    await act(async () => {
      pendingB.resolve([message("b", "Mensagem do Bruno")]);
    });
    expect(await screen.findByText("Mensagem do Bruno")).toBeTruthy();
    await act(async () => {
      pendingA.resolve([message("a", "Mensagem antiga da Alice")]);
    });
    expect(screen.queryByText("Mensagem antiga da Alice")).toBeNull();
    expect(screen.getByText("Mensagem do Bruno")).toBeTruthy();
  });

  it("preserves the new contact draft when an earlier send completes", async () => {
    const sending = deferred();
    api.mockImplementation((route) =>
      route === "/messages" ? sending.promise : Promise.resolve([]),
    );
    const props = {
      user: currentUser,
      onFlash: vi.fn(),
      onContactHandled: vi.fn(),
    };
    const { rerender } = render(<Messages {...props} initialContact={alice} />);
    const input = await screen.findByPlaceholderText("Escreva uma mensagem…");
    fireEvent.change(input, { target: { value: "Mensagem para Alice" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    rerender(<Messages {...props} initialContact={bruno} />);
    fireEvent.change(screen.getByPlaceholderText("Escreva uma mensagem…"), {
      target: { value: "Rascunho para Bruno" },
    });
    await act(async () => {
      sending.resolve(message("sent", "Mensagem para Alice"));
    });
    expect(screen.getByPlaceholderText("Escreva uma mensagem…").value).toBe(
      "Rascunho para Bruno",
    );
    expect(api).toHaveBeenCalledWith(
      "/messages",
      expect.objectContaining({
        body: JSON.stringify({ to: "alice", text: "Mensagem para Alice" }),
      }),
    );
  });

  it("does not erase text typed while sending to the same contact", async () => {
    const sending = deferred();
    api.mockImplementation((route) =>
      route === "/messages" ? sending.promise : Promise.resolve([]),
    );
    render(
      <Messages user={currentUser} initialContact={alice} onFlash={vi.fn()} />,
    );
    const input = await screen.findByPlaceholderText("Escreva uma mensagem…");
    fireEvent.change(input, { target: { value: "Primeira" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    fireEvent.change(input, { target: { value: "Próxima mensagem" } });
    await act(async () => {
      sending.resolve(message("sent", "Primeira"));
    });
    expect(input.value).toBe("Próxima mensagem");
  });

  it("does not let an old poll replace a newer conversation list", async () => {
    const previous = deferred();
    let conversationRequests = 0;
    api.mockImplementation((route) =>
      route === "/conversations"
        ? ++conversationRequests === 1
          ? previous.promise
          : Promise.resolve([bruno])
        : Promise.resolve([]),
    );
    render(
      <Messages user={currentUser} initialContact={alice} onFlash={vi.fn()} />,
    );
    const input = await screen.findByPlaceholderText("Escreva uma mensagem…");
    fireEvent.change(input, { target: { value: "Mensagem" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    expect(await screen.findByRole("button", { name: /Bruno/ })).toBeTruthy();
    await act(async () => {
      previous.resolve([alice]);
    });
    expect(screen.getByRole("button", { name: /Bruno/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Alice/ })).toBeNull();
  });
});

describe("session", () => {
  it("opens the compact navigation, supports Escape, and exposes the map", async () => {
    localStorage.setItem("datatree_token", "session");
    api.mockImplementation(async (route) => route === "/me" ? currentUser : []);
    render(<Root />);
    await screen.findByRole("heading", { name: "Seu feed" });
    const menu = screen.getByRole("button", { name: "Mais" });
    expect(menu.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(menu);
    const panel = screen.getByRole("group", { name: "Mais opções" });
    expect(document.activeElement).toBe(within(panel).getByRole("button", { name: "Arquivos" }));
    fireEvent.keyDown(document.activeElement, { key: "Escape" });
    expect(screen.queryByRole("group", { name: "Mais opções" })).toBeNull();
    expect(document.activeElement).toBe(menu);
    fireEvent.click(menu);
    fireEvent.click(within(screen.getByRole("group", { name: "Mais opções" })).getByRole("button", { name: "Mapa" }));
    expect(screen.queryByRole("group", { name: "Mais opções" })).toBeNull();
    await screen.findByRole("heading", { name: "Pessoas por perto" });
    expect(api.mock.calls.some(([route]) => route === "/map")).toBe(false);
  });

  it("applies the chosen theme immediately and restores it on a new mount", async () => {
    localStorage.setItem("datatree_token", "session");
    api.mockImplementation(async (route) => route === "/me" ? currentUser : []);
    const app = render(<Root />);
    await screen.findByRole("heading", { name: "Seu feed" });
    fireEvent.click(screen.getByRole("button", { name: /Configurações/ }));
    fireEvent.click(screen.getByRole("button", { name: "Modo escuro" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem("datatree_theme")).toBe("dark");
    app.unmount();

    render(<Root />);
    await screen.findByRole("heading", { name: "Seu feed" });
    expect(document.documentElement.dataset.theme).toBe("dark");
    fireEvent.click(screen.getByRole("button", { name: /Configurações/ }));
    expect(screen.getByRole("button", { name: "Modo escuro" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Modo claro" }));
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("guides users to their profile and validates coordinates before saving map visibility", async () => {
    localStorage.setItem("datatree_token", "session");
    api.mockImplementation(async (route, options) => {
      if (route === "/me") return currentUser;
      if (route === "/me/profile") return { ...currentUser, ...JSON.parse(options.body) };
      return [];
    });
    render(<Root />);
    await screen.findByRole("heading", { name: "Seu feed" });
    fireEvent.click(screen.getByRole("button", { name: /Configurações/ }));
    fireEvent.click(screen.getByRole("button", { name: "Configurar localização no perfil" }));
    const edit = screen.getByRole("button", { name: "Editar perfil" });
    edit.focus();
    fireEvent.click(edit);
    const dialog = screen.getByRole("dialog", { name: "Personalizar perfil" });
    expect(screen.getByRole("group", { name: "Sobre você" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Profissão" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Privacidade e localização" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Perfil público" })).toBeTruthy();
    expect(document.activeElement).toBe(dialog);
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(document.activeElement).toBe(edit);
    fireEvent.click(edit);

    const secure=Object.getOwnPropertyDescriptor(window,"isSecureContext");
    let complete;
    try {
      Object.defineProperty(window,"isSecureContext",{value:true,configurable:true});
      vi.stubGlobal("navigator",{geolocation:{getCurrentPosition:ok=>{complete=ok;}}});
      fireEvent.click(screen.getByRole("button",{name:"Preencher região do aparelho"}));
      fireEvent.click(screen.getByRole("button",{name:"Cancelar localização"}));
      complete({coords:{latitude:5,longitude:10}});
      await Promise.resolve();
      expect(screen.getByRole("spinbutton",{name:"Latitude"}).value).toBe("");
      expect(screen.getByRole("button",{name:"Salvar perfil"}).disabled).toBe(false);
    } finally {
      if (secure) Object.defineProperty(window,"isSecureContext",secure);
      else delete window.isSecureContext;
    }

    fireEvent.click(screen.getByRole("checkbox", { name: "Mostrar no mapa" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar perfil" }));
    expect(screen.getByRole("alert").textContent).toMatch(/Informe latitude e longitude/);
    expect(api.mock.calls.some(([route]) => route === "/me/profile")).toBe(false);

    fireEvent.change(screen.getByRole("spinbutton", { name: "Latitude" }), { target: { value: "0" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: "Longitude" }), { target: { value: "-46.5" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar perfil" }));
    expect(screen.getByRole("button", { name: "Salvando…" })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const [, options] = api.mock.calls.find(([route]) => route === "/me/profile");
    expect(JSON.parse(options.body)).toMatchObject({ showOnMap: true, latitude: 0, longitude: -46.5 });
    expect(JSON.parse(options.body)).not.toHaveProperty("email");
  });

  it("keeps the token on temporary server failures and supports retry", async () => {
    localStorage.setItem("datatree_token", "session");
    let attempts = 0;
    api.mockImplementation(async (route) => {
      if (route === "/me") {
        if (++attempts === 1) throw new Error("Servidor indisponível");
        return currentUser;
      }
      return [];
    });
    render(<Root />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(localStorage.getItem("datatree_token")).toBe("session");
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(
      await screen.findByRole("heading", { name: "Seu feed" }),
    ).toBeTruthy();
  });

  it("opens each main page and logs out through settings", async () => {
    localStorage.setItem("datatree_token", "session");
    api.mockImplementation(async (route) =>
      route === "/me" ? currentUser : [],
    );
    render(<Root />);
    await screen.findByRole("heading", { name: "Seu feed" });
    for (const [navigation, title] of [
      ["Mensagens", "Mensagens"],
      ["Arquivos", "Arquivos"],
      ["Explorar", "Explore"],
      ["Mapa", "Pessoas por perto"],
    ]) {
      fireEvent.click(
        screen.getByRole("button", { name: navigation, exact: true }),
      );
      expect(
        await screen.findByRole("heading", { name: title, exact: true }),
      ).toBeTruthy();
    }
    fireEvent.click(
      screen.getByRole("button", { name: "Meu perfil", exact: true }),
    );
    expect(
      await screen.findByRole("button", { name: "Editar perfil" }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Configurações/ }));
    fireEvent.click(screen.getByRole("button", { name: "Sair da conta" }));
    expect(
      await screen.findByRole("heading", { name: "Bem-vindo de volta." }),
    ).toBeTruthy();
    expect(localStorage.getItem("datatree_token")).toBeNull();
  });

  it("opens a shared post by its identifier", async () => {
    localStorage.setItem("datatree_token", "session");
    window.history.replaceState(null, "", "/?post=shared");
    api.mockImplementation(async (route) =>
      route === "/me"
        ? currentUser
        : route === "/posts/shared"
          ? {
              id: "shared",
              content: "Publicação compartilhada",
              author: alice,
              likes: 0,
              comments: 0,
              createdAt: "2026-01-01",
            }
          : [],
    );
    render(<Root />);
    expect(await screen.findByText("Publicação compartilhada")).toBeTruthy();
  });
});

it("reports file editing errors and enables another save attempt", async () => {
  const onFlash = vi.fn(),
    onDone = vi.fn();
  api
    .mockRejectedValueOnce(new Error("Falha ao salvar"))
    .mockResolvedValueOnce({});
  render(
    <EditFile
      file={{
        id: "file",
        name: "report.txt",
        visibility: "private",
        folder: "",
        description: "",
        tags: "",
      }}
      onFlash={onFlash}
      onDone={onDone}
      onClose={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
  await waitFor(() => expect(onFlash).toHaveBeenCalledWith("Falha ao salvar"));
  expect(onDone).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Salvar alterações" }));
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
});

it("updates the comment count after posting", async () => {
  api.mockImplementation(async (route, options) =>
    options?.method === "POST" ? {} : [],
  );
  const post = {
    id: "post",
    author: alice,
    content: "Post",
    createdAt: "2026-01-01",
    likes: 0,
    liked: false,
    comments: 0,
  };
  render(<Post post={post} onFlash={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Comentários (0)" }));
  fireEvent.change(screen.getByPlaceholderText("Escreva um comentário…"), {
    target: { value: "Comentário" },
  });
  api.mockImplementation(async (route, options) =>
    options?.method === "POST"
      ? {}
      : [{ id: "comment", user: currentUser, text: "Comentário" }],
  );
  fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
  expect(await screen.findByRole("button", { name: "Comentários (1)" })).toBeTruthy();
});

it("shows preview failures instead of loading forever", async () => {
  request.mockRejectedValue(new Error("Imagem indisponível"));
  render(
    <ProtectedImage
      file={{ name: "image.png", previewUrl: "/api/files/file/preview" }}
    />,
  );
  expect(await screen.findByText("Imagem indisponível")).toBeTruthy();
  expect(screen.queryByText("Carregando imagem…")).toBeNull();
});

it("agrupa pessoas por faixas, sem pinos precisos e sem consultar localização sozinho", async () => {
  const onOpenProfile = vi.fn();
  api.mockResolvedValue({ people: [
    { ...alice, withinKm: 5 },
    { ...bruno, withinKm: 15 },
  ] });
  const { container } = render(<MapView user={{ ...currentUser, latitude: 0, longitude: -46 }}
    onOpenProfile={onOpenProfile} />);
  expect(api.mock.calls).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "Usar região salva" }));
  await screen.findByRole("heading", { name: /Até 5 km/ });
  expect(screen.getByRole("heading", { name: /De 5 a 15 km/ })).toBeTruthy();
  expect(container.querySelector(".map-pin")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Alice/ }));
  expect(onOpenProfile.mock.calls[0][0].id).toBe(alice.id);
});

it("keeps the new file list when an older refresh finishes later", async () => {
  const previous = deferred();
  let requests = 0;
  const file = {
    id: "new",
    name: "Novo arquivo.txt",
    visibility: "private",
    size: 10,
    folder: "",
    tags: "",
  };
  api.mockImplementation((route) =>
    route === "/files"
      ? ++requests === 1
        ? previous.promise
        : Promise.resolve([file])
      : Promise.resolve({}),
  );
  render(<Files onFlash={vi.fn()} refresh={0} />);
  fireEvent.click(screen.getByRole("button", { name: "＋ Enviar arquivos" }));
  const input = screen.getByLabelText("Selecionar arquivos");
  fireEvent.change(input, {
    target: {
      files: [new File(["test"], "Novo arquivo.txt", { type: "text/plain" })],
    },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Enviar arquivos", exact: true }),
  );
  expect(await screen.findByTitle("Novo arquivo.txt")).toBeTruthy();
  await act(async () => {
    previous.resolve([]);
  });
  expect(screen.getByTitle("Novo arquivo.txt")).toBeTruthy();
});

it("ignores an old comments response after a new comment is saved", async () => {
  const previous = deferred();
  let loads = 0;
  api.mockImplementation((route, options) =>
    options?.method === "POST"
      ? Promise.resolve({})
      : ++loads === 1
        ? previous.promise
        : Promise.resolve([
            { id: "new-comment", user: currentUser, text: "Comentário novo" },
          ]),
  );
  render(
    <Post
      post={{
        id: "post",
        author: alice,
        createdAt: "2026-01-01",
        likes: 0,
        comments: 0,
      }}
      onFlash={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Comentários (0)" }));
  fireEvent.change(screen.getByPlaceholderText("Escreva um comentário…"), {
    target: { value: "Comentário novo" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
  expect(await screen.findByText("Comentário novo")).toBeTruthy();
  await act(async () => {
    previous.resolve([]);
  });
  expect(screen.getByText("Comentário novo")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Comentários (1)" })).toBeTruthy();
});

it("updates the following count after following someone in Explore", async () => {
  localStorage.setItem("datatree_token", "session");
  api.mockImplementation(async (route) =>
    route === "/me"
      ? currentUser
      : route.startsWith("/users?")
        ? [alice]
        : route.endsWith("/follow")
          ? { following: true }
          : [],
  );
  render(<Root />);
  await screen.findByRole("heading", { name: "Seu feed" });
  fireEvent.click(
    screen.getByRole("button", { name: "Explorar", exact: true }),
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Seguir", exact: true }),
  );
  await screen.findByRole("button", { name: "Seguindo", exact: true });
  fireEvent.click(screen.getByRole("button", { name: "Feed", exact: true }));
  await waitFor(() => {
    const followingLabel = screen.getByText("seguindo", { selector: "small" });
    expect(followingLabel.parentElement.textContent).toBe("1seguindo");
  });
});

it("refreshes follower-only files immediately after following a profile", async () => {
  localStorage.setItem("datatree_token", "session");
  let following = false;
  api.mockImplementation(async (route) => {
    if (route === "/me") return currentUser;
    if (route.startsWith("/users?")) return [{ ...alice, isFollowing: false }];
    if (route === "/users/alice") return { ...alice, isFollowing: following };
    if (route === "/users/alice/follow") {
      following = !following;
      return { following, user: { ...alice, isFollowing: following } };
    }
    if (route === "/users/alice/files")
      return following
        ? [
            {
              id: "shared",
              name: "Arquivo para seguidores.txt",
              size: 10,
              visibility: "followers",
            },
          ]
        : [];
    return [];
  });
  render(<Root />);
  await screen.findByRole("heading", { name: "Seu feed" });
  fireEvent.click(
    screen.getByRole("button", { name: "Explorar", exact: true }),
  );
  fireEvent.click(await screen.findByText("Alice", { selector: "b" }));
  await screen.findByText("Nenhum arquivo compartilhado com você.");
  fireEvent.click(screen.getByRole("button", { name: "Seguir", exact: true }));
  expect(await screen.findByText("Arquivo para seguidores.txt")).toBeTruthy();
});

it("navigates videos with buttons, keyboard and swipes, and loads further pages", async () => {
  const clip = (id) => ({ id, content: `Clipe ${id}` });
  api.mockImplementation(async (route) => route === "/videos" ? { posts: [clip("1"), clip("2")], nextOffset: 2 }
    : route === "/videos?offset=2" ? { posts: [clip("3")], nextOffset: null } : []);
  const Clip = ({ post }) => <div className="post-video">{post.content}</div>;
  render(<Videos user={currentUser} onFlash={vi.fn()} onOpenProfile={vi.fn()} PostComponent={Clip} />);
  expect(await screen.findByText("Clipe 1")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Próximo vídeo" }));
  expect(await screen.findByText("Clipe 2")).toBeTruthy();
  await waitFor(() => expect(api).toHaveBeenCalledWith("/videos?offset=2", expect.anything()));
  fireEvent.keyDown(screen.getByLabelText("Navegação de vídeos"), { key: "ArrowDown" });
  expect(await screen.findByText("Clipe 3")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Próximo vídeo" }).disabled).toBe(true);
  fireEvent.touchStart(screen.getByText("Clipe 3"), { changedTouches: [{ clientY: 100 }] });
  fireEvent.touchEnd(screen.getByText("Clipe 3"), { changedTouches: [{ clientY: 250 }] });
  expect(await screen.findByText("Clipe 2")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Vídeo anterior" }));
  expect(await screen.findByText("Clipe 1")).toBeTruthy();
});

it("reposts and undoes a repost using the persisted server count", async () => {
  api.mockResolvedValueOnce({ reposted: true, reposts: 1 }).mockResolvedValueOnce({ reposted: false, reposts: 0 });
  render(<Post post={{ id: "clip", author: alice, content: "Vídeo", createdAt: "2026-01-01", likes: 0, comments: 0 }} onFlash={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "⇄ Repostar 0" }));
  const reposted = await screen.findByRole("button", { name: "⇄ Repostado 1" });
  expect(reposted.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(reposted);
  expect(await screen.findByRole("button", { name: "⇄ Repostar 0" })).toBeTruthy();
});

it("staff removes a post with a required reason and updates the displayed list", async () => {
  api.mockResolvedValue(null);
  const onDelete = vi.fn();
  render(<Post post={{ id: "clip", canRemove: true, author: alice, createdAt: "2026-01-01", likes: 0, comments: 0 }} onFlash={vi.fn()} onDelete={onDelete} />);
  fireEvent.click(screen.getByRole("button", { name: "Derrubar" }));
  expect(screen.getByRole("button", { name: "Confirmar remoção" }).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Motivo da remoção"), { target: { value: "Violação das regras" } });
  fireEvent.click(screen.getByRole("button", { name: "Confirmar remoção" }));
  await waitFor(() => expect(onDelete).toHaveBeenCalledTimes(1));
  expect(api.mock.calls[0][0]).toBe("/moderation/posts/clip/remove");
  expect(JSON.parse(api.mock.calls[0][1].body).reason).toBe("Violação das regras");
});

it("shows staff only the permitted account actions and sends suspension duration and reason", async () => {
  api.mockImplementation(async (route) => route.startsWith("/moderation/users?") ? [{ ...alice, title: "usuario" }]
    : (route === "/moderation/log" || route === "/moderation/reports") ? [] : alice);
  render(<Moderation user={{ ...currentUser, title: "staff" }} onFlash={vi.fn()} />);
  await screen.findByText("Alice");
  expect(screen.queryByRole("button", { name: "Banir" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Dar staff" })).toBeNull();
  fireEvent.change(screen.getByLabelText("Motivo da ação"), { target: { value: "Regra da comunidade" } });
  fireEvent.change(screen.getByLabelText("Dias de suspensão"), { target: { value: "7" } });
  fireEvent.click(screen.getByRole("button", { name: "Suspender" }));
  await waitFor(() => expect(api).toHaveBeenCalledWith("/moderation/users/alice/penalty", expect.objectContaining({ method: "POST", body: JSON.stringify({ action: "suspend", days: 7, reason: "Regra da comunidade" }) })));
});

it("dev can grant and withdraw staff in the moderation panel", async () => {
  let title = "usuario";
  api.mockImplementation(async (route, options) => {
    if (route.startsWith("/moderation/users?")) return [{ ...alice, title }];
    if (route.endsWith("/title")) { title = JSON.parse(options.body).title; return { ...alice, title }; }
    return [];
  });
  render(<Moderation user={{ ...currentUser, title: "dev" }} onFlash={vi.fn()} />);
  await screen.findByRole("button", { name: "Dar staff" });
  fireEvent.change(screen.getByLabelText("Motivo da ação"), { target: { value: "Equipe" } });
  fireEvent.click(screen.getByRole("button", { name: "Dar staff" }));
  await screen.findByRole("button", { name: "Retirar staff" });
  fireEvent.change(screen.getByLabelText("Motivo da ação"), { target: { value: "Fim da função" } });
  fireEvent.click(screen.getByRole("button", { name: "Retirar staff" }));
  expect(await screen.findByRole("button", { name: "Dar staff" })).toBeTruthy();
});

it("keeps likes and reposts when returning to an earlier video", async () => {
  const posts = ["first", "second"].map((id) => ({ id, author: alice, content: id, createdAt: "2026-01-01", likes: 0, liked: false, comments: 0, reposts: 0 }));
  api.mockImplementation(async (route) => route === "/videos" ? { posts, nextOffset: null }
    : route.endsWith("/like") ? { liked: true, likes: 1 }
    : route.endsWith("/repost") ? { reposted: true, reposts: 1 } : []);
  render(<Videos user={currentUser} onFlash={vi.fn()} onOpenProfile={vi.fn()} PostComponent={Post} />);
  await screen.findByText("first");
  fireEvent.click(screen.getByRole("button", { name: "Curtir" }));
  await screen.findByRole("button", { name: "Curtir (curtido)" });
  fireEvent.click(screen.getByRole("button", { name: "⇄ Repostar 0" }));
  await screen.findByRole("button", { name: "⇄ Repostado 1" });
  fireEvent.click(screen.getByRole("button", { name: "Próximo vídeo" }));
  await screen.findByText("second");
  fireEvent.click(screen.getByRole("button", { name: "Vídeo anterior" }));
  expect(await screen.findByRole("button", { name: "Curtir (curtido)" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "⇄ Repostado 1" })).toBeTruthy();
});

it("publishes a video with its caption and selected privacy", async () => {
  api.mockImplementation(async (route) => route === "/videos" ? { posts: [], nextOffset: null }
    : route === "/files/upload" ? { id: "uploaded", visibility: "followers" } : {});
  render(<Videos user={currentUser} onFlash={vi.fn()} PostComponent={Post} />);
  fireEvent.click(screen.getByRole("button", { name: "＋ Publicar vídeo" }));
  const file = new File(["video contents"], "clip.webm", { type: "video/webm" });
  fireEvent.change(screen.getByLabelText("Vídeo (até 50 MB)"), { target: { files: [file] } });
  fireEvent.change(screen.getByLabelText("Legenda"), { target: { value: "Meu vídeo" } });
  fireEvent.change(screen.getByLabelText("Quem pode assistir"), { target: { value: "followers" } });
  fireEvent.submit(screen.getByLabelText("Vídeo (até 50 MB)").closest("form"));
  await waitFor(() => expect(api).toHaveBeenCalledWith("/posts", expect.objectContaining({ method: "POST", body: JSON.stringify({ content: "Meu vídeo", fileId: "uploaded" }) })));
  const upload = api.mock.calls.find(([route]) => route === "/files/upload")[1];
  expect(upload.body.get("visibility")).toBe("followers");
  expect(upload.body.get("file").name).toBe("clip.webm");
});

it("abre um cartão público sem consultar a sessão", async () => {
  const previousUrl = window.location.href;
  window.history.replaceState(null, "", "/?card=alice");
  api.mockImplementation(async (path) => path === "/public/cards/alice" ? {
    username: "alice", title: "Portfólio da Alice", description: "Meu trabalho", theme: "grafite",
    links: [{ label: "Arquivos de referência", url: "https://example.org/material" }],
  } : []);
  const app = render(<Root />);
  try {
    await screen.findByRole("heading", { name: "Portfólio da Alice" });
    const anchor = screen.getByRole("link", { name: /Arquivos de referência/ });
    expect(anchor.href).toBe("https://example.org/material");
    expect(anchor.rel.includes("noopener")).toBeTruthy();
    expect(api.mock.calls.map(([path]) => path)).toEqual(["/public/cards/alice"]);
  } finally {
    app.unmount();
    window.history.replaceState(null, "", previousUrl);
  }
});

it("salva um post do feed e desfaz direto da aba Salvos", async () => {
  const sample = { id: "salvo", author: alice, content: "Ler de novo", createdAt: "2026-01-01T12:00:00Z",
    likes: 0, comments: 0, reposts: 0, liked: false };
  let saved = false;
  localStorage.setItem("datatree_token", "session");
  api.mockImplementation(async (route, options) => {
    if (route === "/me") return currentUser;
    if (route === "/feed") return [{ ...sample, bookmarked: saved }];
    if (route === "/bookmarks") return { posts: saved ? [{ ...sample, bookmarked: true }] : [], nextCursor: null };
    if (route === "/posts/salvo/bookmark") {
      saved = options.method === "PUT";
      return { bookmarked: saved };
    }
    return [];
  });
  render(<Root />);
  fireEvent.click(await screen.findByRole("button", { name: "Salvar publicação" }));
  const pressed = await screen.findByRole("button", { name: "Remover dos salvos" });
  expect(pressed.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Salvos", exact: true }));
  await screen.findByRole("heading", { name: "Salvos" });
  expect(await screen.findByText("Ler de novo")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Remover dos salvos" }));
  await screen.findByText(/Ninguém é avisado/);
  expect(screen.queryByText("Ler de novo")).toBeNull();
});

it("atualiza uma conversa quando o servidor avisa, sem esperar o intervalo", async () => {
  const live = new window.EventTarget();
  let messages = [];
  api.mockImplementation(async (route) =>
    route === "/conversations" ? [alice] : route === "/messages/alice" ? messages : []);
  render(<Messages user={currentUser} initialContact={alice} onFlash={vi.fn()} live={live} />);
  await screen.findByText("Comece a conversa enviando uma mensagem.");
  messages = [message("instantanea", "Oi, já chegou")];
  live.dispatchEvent(new window.Event("messages"));
  expect(await screen.findByText("Oi, já chegou")).toBeTruthy();
});

it("pesquisa em categorias, abre uma publicação e volta ao mesmo filtro", async () => {
  localStorage.setItem("datatree_token", "session");
  const summary = { id: "buscar-video", excerpt: "Oficina de música", author: "Alice", username: "alice" };
  api.mockImplementation(async (route) => {
    if (route === "/me") return currentUser;
    if (route === "/search?q=musica") return {
      people: [{ ...alice, name: "Alice Música" }], posts: [],
      videos: [summary],
    };
    if (route === "/posts/buscar-video") return {
      ...summary, author: alice, content: "Detalhes da oficina",
      createdAt: "2026-01-01T12:00:00Z", liked: false, likes: 0, comments: 0,
    };
    return [];
  });
  render(<Root />);
  const search = await screen.findByRole("searchbox", { name: "Pesquisar no DataTree" });
  fireEvent.change(search, { target: { value: "musica" } });
  await screen.findByText("Oficina de música");
  const group = screen.getByRole("group", { name: "Tipo do resultado" });
  fireEvent.click(within(group).getByRole("button", { name: "Vídeos" }));
  expect(screen.queryByText("Alice Música")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /Oficina de música/ }));
  await screen.findByText("Detalhes da oficina");
  fireEvent.click(screen.getByRole("button", { name: "Voltar aos resultados" }));
  await screen.findByText("Oficina de música");
  expect(within(screen.getByRole("group", { name: "Tipo do resultado" }))
    .getByRole("button", { name: "Vídeos" }).getAttribute("aria-pressed")).toBe("true");
});

it("filtra arquivos por nome sem acento e pela pasta", async () => {
  api.mockImplementation(async (route) => route === "/files" ? [
    { id: "p1", name: "Álbum de música.txt", size: 10, visibility: "private", folder: "Faculdade", tags: "projeto" },
    { id: "p2", name: "Música antiga.txt", size: 10, visibility: "private", folder: "Pessoal" },
  ] : []);
  render(<Files onFlash={vi.fn()} />);
  await screen.findByTitle("Álbum de música.txt");
  fireEvent.change(screen.getByRole("searchbox", { name: "Buscar nos meus arquivos" }), { target: { value: "musica" } });
  expect(screen.getByTitle("Álbum de música.txt")).toBeTruthy();
  expect(screen.getByTitle("Música antiga.txt")).toBeTruthy();
  fireEvent.change(screen.getByRole("combobox", { name: "Pasta" }), { target: { value: "folder:Faculdade" } });
  expect(screen.getByTitle("Álbum de música.txt")).toBeTruthy();
  expect(screen.queryByTitle("Música antiga.txt")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
  expect(screen.getByTitle("Música antiga.txt")).toBeTruthy();
});

it("envia vários arquivos e repete só o que ficou pendente com a mesma chave", async () => {
  let failures = 0;
  const sent = [];
  api.mockImplementation(async (route, options) => {
    if (route === "/files/upload") {
      const name = options.body.get("file").name;
      sent.push({ name, key: new Headers(options.headers).get("X-Upload-Key"), visibility: options.body.get("visibility") });
      if (name === "segundo.txt" && failures++ === 0) throw new Error("Conexão interrompida");
      return { id: name, name };
    }
    return [];
  });
  render(<Files onFlash={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: /Enviar arquivos/ }));
  const dialog = screen.getByRole("dialog", { name: "Enviar arquivos" });
  const files = [new File(["um"], "primeiro.txt"), new File(["dois"], "segundo.txt")];
  expect(within(dialog).getByLabelText("Selecionar arquivos").multiple).toBe(true);
  fireEvent.change(within(dialog).getByLabelText("Selecionar arquivos"), { target: { files } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Enviar arquivos" }));
  const retry = await within(dialog).findByRole("button", { name: "Tentar novamente" });
  expect(within(dialog).queryByText("primeiro.txt")).toBeNull();
  expect(within(dialog).getByText("segundo.txt")).toBeTruthy();
  fireEvent.click(retry);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(sent.map((item) => item.name)).toEqual(["primeiro.txt", "segundo.txt", "segundo.txt"]);
  expect(sent[1].key).toBe(sent[2].key);
  expect(sent.every((item) => item.visibility === "private")).toBe(true);
});

it("troca Comunidade e Seguindo sem que uma resposta antiga misture as duas listas", async () => {
  const slow = deferred();
  const model = { author: alice, createdAt: "2026-01-01T12:00:00Z", liked: false, likes: 0, comments: 0 };
  let followingLoads = 0;
  localStorage.setItem("datatree_token", "session");
  api.mockImplementation(async (route) => {
    if (route === "/me") return currentUser;
    if (route === "/feed") return [{ ...model, id: "geral", content: "Da comunidade" }];
    if (route === "/feed?scope=following") return ++followingLoads === 1
      ? slow.promise : [{ ...model, id: "segue", content: "Das contas que sigo" }];
    return [];
  });
  render(<Root />);
  await screen.findByText("Da comunidade");
  const filters = screen.getByRole("navigation", { name: "Tipo de feed" });
  fireEvent.click(within(filters).getByRole("button", { name: "Seguindo" }));
  await waitFor(() => expect(followingLoads).toBe(1));
  expect(screen.queryByText("Da comunidade")).toBeNull();
  fireEvent.click(within(filters).getByRole("button", { name: "Comunidade" }));
  await screen.findByText("Da comunidade");
  await act(async () => { slow.resolve([{ ...model, id: "antigo", content: "Resposta tardia" }]); });
  expect(screen.queryByText("Resposta tardia")).toBeNull();
  fireEvent.click(within(filters).getByRole("button", { name: "Seguindo" }));
  await screen.findByText("Das contas que sigo");
  expect(screen.queryByText("Da comunidade")).toBeNull();
});

it("envia denúncia de um post sem remover sua publicação automaticamente", async () => {
  const onFlash = vi.fn();
  api.mockImplementation(async () => ({ received: true }));
  render(<Post post={{ id: "reported", author: alice, content: "Post em revisão", likes: 0, comments: 0 }}
    currentUserId={currentUser.id} onFlash={onFlash} />);
  fireEvent.click(screen.getByRole("button", { name: "Denunciar publicação" }));
  const dialog = screen.getByRole("dialog", { name: "Denunciar publicação" });
  expect(within(dialog).getByRole("button", { name: "Enviar denúncia" }).disabled).toBe(true);
  fireEvent.change(within(dialog).getByRole("combobox", { name: "Motivo" }), { target: { value: "spam" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Enviar denúncia" }));
  await screen.findByRole("button", { name: "Denúncia recebida" });
  const [, call] = api.mock.calls.find(([route]) => route === "/posts/reported/report");
  expect(JSON.parse(call.body)).toEqual({ category: "spam", details: "" });
  expect(screen.getByText("Post em revisão")).toBeTruthy();
});

it("pede código para cadastrar em modo convite, sem pedir no login", async () => {
  api.mockImplementation(async (route) => route === "/auth/options" ? { inviteOnly: true } : {});
  render(<Root />);
  const signUp = await screen.findByRole("button", { name: "Criar uma conta" });
  expect(screen.queryByLabelText("Código de convite")).toBeNull();
  fireEvent.click(signUp);
  await screen.findByText("Este piloto aceita cadastro só por convite.");
  expect(screen.getByLabelText("Código de convite").required).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Já tenho uma conta" }));
  expect(screen.queryByLabelText("Código de convite")).toBeNull();
});

it("bloqueia e desbloqueia mensagens no chat mantendo as mensagens do histórico", async () => {
  const onFlash = vi.fn();
  api.mockImplementation(async (route, options) => {
    if (route === "/messages/permissions/alice") return { canSend: true, blockedByMe: false };
    if (route === "/messages/blocks/alice") return {
      canSend: options.method === "DELETE", blockedByMe: options.method === "PUT",
    };
    if (route === "/messages/alice") return [message("old", "Histórico mantido")];
    return [];
  });
  render(<Messages user={currentUser} initialContact={alice} onFlash={onFlash} />);
  await screen.findByText("Histórico mantido");
  fireEvent.click(screen.getByRole("button", { name: "Opções da conversa" }));
  fireEvent.click(screen.getByRole("button", { name: "Bloquear mensagens" }));
  await screen.findByText(/O histórico foi mantido/);
  expect(screen.getByRole("textbox", { name: "Escreva uma mensagem" }).disabled).toBe(true);
  expect(screen.getByText("Histórico mantido")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Desbloquear mensagens" }));
  await waitFor(() => expect(screen.getByRole("textbox", { name: "Escreva uma mensagem" }).disabled).toBe(false));
});

it("gera e revoga um link externo para um arquivo público", async () => {
  const expiresAt = "2027-01-01T12:00:00.000Z";
  api.mockImplementation(async (route, options) => {
    if (route === "/files") return [
      { id: "publico", name: "Portfólio.txt", size: 20, visibility: "public" },
      { id: "privado", name: "Pessoal.txt", size: 20, visibility: "private" },
    ];
    if (route === "/files/publico/share" && options?.method === "POST")
      return { path: "/api/shared-files/any-example", expiresAt };
    if (route === "/files/publico/share" && options?.method === "DELETE") return {};
    return { active: false, expiresAt: null };
  });
  render(<Files onFlash={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Compartilhar Portfólio.txt" }));
  const dialog = screen.getByRole("dialog", { name: "Link de download" });
  expect(screen.queryByRole("button", { name: "Compartilhar Pessoal.txt" })).toBeNull();
  fireEvent.click(await within(dialog).findByRole("button", { name: "Gerar link" }));
  const input = await within(dialog).findByRole("textbox", { name: "Endereço para compartilhar" });
  expect(input.value.endsWith("/api/shared-files/any-example")).toBe(true);
  fireEvent.click(within(dialog).getByRole("button", { name: "Revogar link" }));
  await within(dialog).findByText("Link revogado.");
  expect(within(dialog).queryByRole("textbox", { name: "Endereço para compartilhar" })).toBeNull();
});

it("edita uma publicação e mostra o texto novo com o indicador de edição", async () => {
  const post = { id: "editavel", author: currentUser, content: "Texto antes", likes: 4, comments: 2,
    createdAt: "2026-01-01T12:00:00Z", editVersion: 0 };
  api.mockImplementation(async (route) => route === "/posts/editavel"
    ? { ...post, content: "Texto revisto", editedAt: "2026-01-02T12:00:00Z", editVersion: 1 }
    : {});
  render(<Post post={post} currentUserId={currentUser.id} onFlash={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Editar publicação" }));
  const dialog = screen.getByRole("dialog", { name: "Editar publicação" });
  fireEvent.change(within(dialog).getByRole("textbox", { name: "Texto da publicação" }), { target: { value: "Texto revisto" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Salvar edição" }));
  await screen.findByText("Texto revisto");
  expect(screen.getByText(/Editada/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Comentários (2)" })).toBeTruthy();
  const [, options] = api.mock.calls.find(([route]) => route === "/posts/editavel");
  expect(JSON.parse(options.body)).toEqual({ content: "Texto revisto", editVersion: 0 });
});

it("guarda um rascunho no feed sem publicar e envia a revisão ao publicar de verdade", async () => {
  localStorage.setItem("datatree_token", "session");
  api.mockImplementation(async (route, options) => {
    if (route === "/me") return currentUser;
    if (route === "/me/post-draft") return options?.method === "PUT"
      ? { draft: { content: "Meu texto privado", fileId: null, revision: "rev-teste", updatedAt: "2026-12-01" } }
      : { draft: null };
    return route === "/posts" ? { id: "publicado" } : [];
  });
  render(<Root />);
  const input = await screen.findByPlaceholderText("Compartilhe algo com sua rede…");
  fireEvent.change(input, { target: { value: "Meu texto privado" } });
  await waitFor(() => expect(screen.getByRole("button", { name: "Salvar rascunho" }).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "Salvar rascunho" }));
  await screen.findByText("Editando o rascunho guardado.");
  expect(api.mock.calls.some(([route]) => route === "/posts")).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Publicar", exact: true }));
  await waitFor(() => expect(api.mock.calls.some(([route]) => route === "/posts")).toBe(true));
  const [, options] = api.mock.calls.find(([route]) => route === "/posts");
  expect(JSON.parse(options.body)).toEqual({ content: "Meu texto privado", fileId: null, draftRevision: "rev-teste" });
});

it("checks the DataTree server only on demand, without credentials or a cached response", async () => {
  localStorage.setItem("datatree_token", "session");
  const checks = [];
  let online = true;
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => online });
  vi.stubGlobal("fetch", async (url, options) => {
    if (url === "/api/health") {
      checks.push(options);
      if (checks.length === 1) return new Response("<!doctype html>Outra página");
      return new Response(JSON.stringify({ ok: true, service: "datatree-api" }));
    }
    return new Response(JSON.stringify(url === "/api/me" ? currentUser : []));
  });
  try {
    render(<Root />);
    await screen.findByRole("heading", { name: "Seu feed" });
    fireEvent.click(screen.getByRole("button", { name: "Configurações", exact: true }));
    const diagnostics = screen.getByRole("region", { name: "Conexão com o servidor" });
    const button = within(diagnostics).getByRole("button", { name: "Testar conexão" });
    expect(checks).toHaveLength(0);
    online = false;
    fireEvent(window, new window.Event("offline"));
    fireEvent.click(button);
    expect(within(diagnostics).getByRole("status").textContent).toContain("sem conexão");
    expect(checks).toHaveLength(0);
    online = true;
    fireEvent(window, new window.Event("online"));
    expect(checks).toHaveLength(0);
    fireEvent.click(button);
    await within(diagnostics).findByText(/respondeu, mas não confirmou/);
    expect(checks[0].cache).toBe("no-store");
    expect(checks[0].credentials).toBe("omit");
    expect(checks[0].headers).toBeUndefined();
    fireEvent.click(button);
    await within(diagnostics).findByText("O servidor do DataTree está respondendo.");
    expect(localStorage.getItem("datatree_token")).toBe("session");
  } finally {
    delete navigator.onLine;
  }
});

it("allows retrying a failed private export from Settings", async () => {
  localStorage.setItem("datatree_token", "session");
  const pending = deferred();
  const routes = vi.fn(async (url, options) => {
    if (url === "/api/me/export") return pending.promise;
    return new Response(JSON.stringify(url === "/api/me" ? currentUser : []));
  });
  vi.stubGlobal("fetch", routes);
  render(<Root />);
  await screen.findByRole("heading", { name: "Seu feed" });
  fireEvent.click(screen.getByRole("button", { name: /Configurações/ }));
  const region = screen.getByRole("region", { name: "Seus dados" });
  fireEvent.click(within(region).getByRole("button", { name: "Baixar meus dados" }));
  const busy = within(region).getByRole("button", { name: "Preparando cópia…" });
  expect(busy.disabled).toBe(true);
  fireEvent.click(busy);
  const attempts = routes.mock.calls.filter(([url]) => url === "/api/me/export");
  expect(attempts.length).toBe(1);
  expect(attempts[0][1].headers.get("Authorization")).toBe("Bearer session");
  expect(attempts[0][1].cache).toBe("no-store");
  pending.resolve(new Response(JSON.stringify({ error: "Tente de novo" }), { status: 503 }));
  expect(await screen.findByText("Tente de novo")).toBeTruthy();
  expect(within(region).getByRole("button", { name: "Baixar meus dados" }).disabled).toBe(false);
});

describe("primeiros passos", () => {
  it("offers a compact guide to new accounts, with a shortcut to the existing composer", async () => {
    localStorage.setItem("datatree_token", "session");
    api.mockImplementation(async (url) => url === "/me"
      ? { ...currentUser, createdAt: new Date(Date.now() - 86400000).toISOString() }
      : []);
    render(<Root />);
    const guide = await screen.findByRole("region", { name: "Primeiros passos" });
    expect(within(guide).queryByRole("list")).toBeNull();
    const composer = screen.getByPlaceholderText("Compartilhe algo com sua rede…");
    fireEvent.change(composer, { target: { value: "Texto ainda não publicado" } });
    fireEvent.click(within(guide).getByRole("button", { name: "Ver guia" }));
    expect(document.activeElement).toBe(within(guide).getByRole("heading", { name: "Primeiros passos" }));
    expect(within(guide).getAllByRole("listitem")).toHaveLength(4);
    fireEvent.click(within(guide).getByRole("button", { name: "Ir para o campo de publicação" }));
    expect(document.activeElement).toBe(composer);
    expect(composer.value).toBe("Texto ainda não publicado");
    expect(api.mock.calls.some(([, options]) => /POST|PUT|PATCH|DELETE/.test(options?.method || ""))).toBe(false);
  });

  it("remembers dismissals per account on this device and reopens from Settings", async () => {
    localStorage.setItem("datatree_token", "session");
    let account = { ...currentUser, createdAt: new Date().toISOString() };
    api.mockImplementation(async (url) => url === "/me" ? account : []);
    let app = render(<Root />);
    const guide = await screen.findByRole("region", { name: "Primeiros passos" });
    fireEvent.click(within(guide).getByRole("button", { name: "Ocultar guia" }));
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Seu feed" }));
    app.unmount();
    app = render(<Root />);
    await screen.findByRole("heading", { name: "Seu feed" });
    expect(screen.queryByRole("region", { name: "Primeiros passos" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Configurações/ }));
    fireEvent.click(screen.getByRole("button", { name: "Abrir guia de primeiros passos" }));
    const reopened = screen.getByRole("region", { name: "Primeiros passos" });
    expect(document.activeElement).toBe(within(reopened).getByRole("heading", { name: "Primeiros passos" }));
    fireEvent.click(within(reopened).getByRole("button", { name: "Abrir Explorar" }));
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Explore" }));
    app.unmount();

    account = { ...account, id: "different-account" };
    app = render(<Root />);
    expect(await screen.findByRole("region", { name: "Primeiros passos" })).toBeTruthy();
    app.unmount();
    account = { ...account, createdAt: new Date(Date.now() - 30 * 86400000).toISOString() };
    render(<Root />);
    await screen.findByRole("heading", { name: "Seu feed" });
    expect(screen.queryByRole("region", { name: "Primeiros passos" })).toBeNull();
  });
});

it("opens preferences from notifications and submits only changed options, preserving choices on an error", async () => {
  localStorage.setItem("datatree_token", "session");
  const initial = { like: true, comment: true, repost: true, follow: true, message: true };
  const edits = [];
  async function mockedFetch(url, options) {
    const response = (data, status = 200) => new Response(JSON.stringify(data), { status });
    if (url === "/api/me") return response(currentUser);
    if (url === "/api/me/message-privacy") return response({ policy: "everyone", blocked: [] });
    if (url === "/api/me/notification-preferences") {
      if (options.method !== "PATCH") return response(initial);
      edits.push(JSON.parse(options.body));
      return edits.length === 1 ? response({ error: "Falha temporária" }, 503) : response({ ...initial, ...edits.at(-1) });
    }
    return response([]);
  }
  vi.stubGlobal("fetch", mockedFetch);
  render(<Root />);
  await screen.findByRole("heading", { name: "Seu feed" });
  fireEvent.click(screen.getByRole("button", { name: "Notificações" }));
  fireEvent.click(screen.getByRole("button", { name: "Preferências" }));
  const region = screen.getByRole("region", { name: "Preferências de notificação" });
  expect(document.activeElement).toBe(within(region).getByRole("heading", { name: "Preferências de notificação" }));
  const likes = await within(region).findByRole("checkbox", { name: "Curtidas" });
  const save = within(region).getByRole("button", { name: "Salvar notificações" });
  expect(save.disabled).toBe(true);
  fireEvent.click(likes);
  fireEvent.click(save);
  expect(await within(region).findByText("Falha temporária")).toBeTruthy();
  expect(likes.checked).toBe(false);
  fireEvent.click(save);
  expect(await screen.findByText("Preferências de notificação salvas.")).toBeTruthy();
  expect(edits).toEqual([{ like: false }, { like: false }]);
  expect(likes.checked).toBe(false);
  expect(save.disabled).toBe(true);
});

it("opens the notification's comment thread and chat, only marking the selected item as read", async () => {
  localStorage.setItem("datatree_token", "session");
  const notices = [
    { id: "comment-note", type: "comment", message: "comentou na sua publicação.", target: { kind: "post", id: "my-post", comments: true } },
    { id: "message-note", type: "message", message: "enviou uma mensagem.", target: { kind: "chat", person: alice } },
  ].map((notice) => ({ ...notice, actor: alice, read: false, createdAt: "2026-12-11T12:00:00Z" }));
  const seen = new Set();
  api.mockImplementation(async (route) => {
    if (route === "/me") return currentUser;
    if (route === "/notifications") return notices.map((n) => ({ ...n, read: seen.has(n.id) }));
    const mark = route.match(/^\/notifications\/(.+)\/read$/);
    if (mark) { seen.add(mark[1]); return { read: true }; }
    if (route === "/posts/my-post") return { id: "my-post", author: currentUser, content: "Publicação da central", comments: 1, likes: 0, createdAt: "2026-12-11T12:00:00Z" };
    if (route === "/posts/my-post/comments") return [{ id: "comment-row", user: alice, text: "Comentário aberto direto" }];
    if (route === "/messages/alice") return [message("notif-message", "Conversa aberta direto")];
    return [];
  });
  render(<Root />);
  await screen.findByRole("heading", { name: "Seu feed" });
  fireEvent.click(screen.getByRole("button", { name: "Notificações" }));
  fireEvent.click(await screen.findByRole("button", { name: "Ver comentários" }));
  expect(await screen.findByText("Comentário aberto direto")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Comentários (1)" }).getAttribute("aria-expanded")).toBe("true");
  expect([...seen]).toEqual(["comment-note"]);
  fireEvent.click(screen.getByRole("button", { name: "Voltar às notificações" }));
  expect(screen.getAllByText(/Não lida/)).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Abrir conversa" }));
  expect(await screen.findByText("Conversa aberta direto")).toBeTruthy();
  expect([...seen]).toEqual(["comment-note", "message-note"]);
});

it("pins an older post on the profile and restores the order when unpinned", async () => {
  localStorage.setItem("datatree_token", "session");
  let pinned = null;
  const row = (id, content, date) => ({
    id, content, author: currentUser, createdAt: date, likes: 0, comments: 0, pinned: false,
  });
  const later = row("new", "Publicação recente do perfil", "2026-12-11T12:00:00Z");
  const older = row("old", "Publicação antiga do perfil", "2026-11-11T12:00:00Z");
  api.mockImplementation(async (url, options) => {
    if (url === "/me") return currentUser;
    if (url === "/users/me/posts") return [later, older];
    if (url === "/posts/old/pin") {
      pinned = options.method === "PUT" ? older.id : null;
      return { pinnedPostId: pinned };
    }
    return [];
  });
  render(<Root />);
  await screen.findByRole("heading", { name: "Seu feed" });
  fireEvent.click(screen.getByRole("button", { name: "Eu · Abrir meu perfil" }));
  const olderText = await screen.findByText(older.content);
  const olderPost = olderText.closest("article");
  fireEvent.click(within(olderPost).getByRole("button", { name: "Fixar no perfil" }));
  await within(olderPost).findByText(/Fixada no perfil/);
  expect(pinned).toBe("old");
  expect(screen.getAllByRole("article")[0]).toBe(olderPost);
  fireEvent.click(within(olderPost).getByRole("button", { name: "Desafixar do perfil" }));
  await waitFor(() => expect(screen.getAllByRole("article")[1]).toBe(olderPost));
  expect(pinned).toBeNull();
  expect(within(olderPost).queryByText(/Fixada no perfil/)).toBeNull();
});

it("prepends older chat messages without losing live updates or the unsent draft", async () => {
  const live = new window.EventTarget();
  const older = deferred();
  const recent = message("recent", "Mensagem recente da conversa paginada");
  const inbound = message("inbound", "Chegou enquanto lia o histórico");
  let afterLoads = 0;
  vi.stubGlobal("fetch", async (url) => {
    const respond = (rows, headers) => new Response(JSON.stringify(rows), { headers });
    if (url === "/api/messages/alice") return respond([recent], { "X-Next-Cursor": "recent", "X-Latest-Cursor": "recent" });
    if (url === "/api/messages/alice?before=recent") return older.promise;
    if (url === "/api/messages/alice?after=recent") {
      afterLoads++;
      return respond([inbound], { "X-Latest-Cursor": "inbound" });
    }
    return respond([]);
  });
  const { container } = render(<Messages user={currentUser} initialContact={alice} onFlash={vi.fn()} live={live} />);
  await screen.findByText(recent.text);
  const composer = screen.getByRole("textbox", { name: "Escreva uma mensagem" });
  fireEvent.change(composer, { target: { value: "Rascunho mantido" } });
  fireEvent.click(screen.getByRole("button", { name: "Carregar mensagens anteriores" }));
  expect(screen.getByRole("button", { name: "Carregar mensagens anteriores" }).disabled).toBe(true);
  live.dispatchEvent(new window.Event("messages"));
  await screen.findByText(inbound.text);
  await act(async () => older.resolve(new Response(JSON.stringify([
    message("older", "Mensagem de uma página antiga"), recent,
  ]))));
  expect([...container.querySelectorAll(".bubble")].map((bubble) => bubble.firstChild.textContent)).toEqual([
    "Mensagem de uma página antiga", recent.text, inbound.text,
  ]);
  expect(afterLoads).toBe(1);
  expect(composer.value).toBe("Rascunho mantido");
  expect(screen.queryByRole("button", { name: "Carregar mensagens anteriores" })).toBeNull();
});

it("cites an exact message, cancels without losing text, and clears the quote after sending", async () => {
  const original = message("to-quote", "A mensagem que será citada");
  const sent = message("quoted-reply", "A resposta digitada");
  sent.sender_id = currentUser.id;
  sent.replyTo = { id: original.id, senderId: alice.id, excerpt: original.text };
  const calls = [];
  api.mockImplementation(async (route, options) => {
    if (route === "/messages" && options.method === "POST") {
      calls.push(JSON.parse(options.body));
      return sent;
    }
    if (route === "/messages/alice") return calls.length ? [original, sent] : [original];
    return [];
  });
  render(<Messages user={currentUser} initialContact={alice} onFlash={vi.fn()} />);
  await screen.findByText(original.text);
  const input = screen.getByRole("textbox", { name: "Escreva uma mensagem" });
  fireEvent.change(input, { target: { value: sent.text } });
  const reply = screen.getByRole("button", { name: "Responder mensagem de Alice" });
  fireEvent.click(reply);
  const preview = screen.getByRole("group", { name: "Resposta selecionada" });
  expect(within(preview).getByText(original.text)).toBeTruthy();
  expect(document.activeElement).toBe(input);
  fireEvent.click(within(preview).getByRole("button", { name: "Cancelar resposta" }));
  expect(input.value).toBe(sent.text);
  expect(screen.queryByRole("group", { name: "Resposta selecionada" })).toBeNull();
  fireEvent.click(reply);
  fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
  const bubble = (await screen.findByText(sent.text)).closest(".bubble");
  expect(within(bubble).getByText(original.text)).toBeTruthy();
  expect(calls).toEqual([{ to: alice.id, text: sent.text, replyToId: original.id }]);
  expect(screen.queryByRole("group", { name: "Resposta selecionada" })).toBeNull();
  expect(input.value).toBe("");
});

it("searches history privately and replies to an older match without losing the draft", async () => {
  const result = {
    ...message("antiga-no-chat", "Revisão do trabalho em grupo"),
    snippet: { before: "", match: "Revisão", after: " do trabalho em grupo", clipped: false },
  };
  const searchCalls = [];
  api.mockImplementation(async (route, options) => {
    if (route === "/messages/alice/search") {
      searchCalls.push([options.method, JSON.parse(options.body)]);
      return { matches: [result], nextCursor: null };
    }
    return [];
  });
  render(<Messages user={currentUser} initialContact={alice} onFlash={vi.fn()} />);
  const composer = await screen.findByRole("textbox", { name: "Escreva uma mensagem" });
  fireEvent.change(composer, { target: { value: "Meu texto ainda não enviado" } });
  fireEvent.click(screen.getByRole("button", { name: "Buscar na conversa" }));
  const dialog = screen.getByRole("dialog", { name: "Buscar na conversa" });
  fireEvent.change(within(dialog).getByRole("searchbox", { name: "Palavra ou trecho" }), { target: { value: "revisao" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Buscar", exact: true }));
  expect((await within(dialog).findByText("Revisão")).tagName).toBe("MARK");
  fireEvent.click(within(dialog).getByRole("button", { name: "Responder a esta mensagem" }));
  expect(screen.queryByRole("dialog", { name: "Buscar na conversa" })).toBeNull();
  expect(composer.value).toBe("Meu texto ainda não enviado");
  expect(document.activeElement).toBe(composer);
  expect(within(screen.getByRole("group", { name: "Resposta selecionada" })).getByText(result.text)).toBeTruthy();
  expect(searchCalls).toEqual([["POST", { query: "revisao" }]]);
});

it("chooses and sends a private file in chat without requiring text", async () => {
  const file = { id: "arquivo-proprio", name: "Meu arquivo.png", size: 20, visibility: "private" };
  const sent = [];
  api.mockImplementation(async (route, options) => {
    if (route === "/files") return [file];
    if (route === "/messages" && options.method === "POST") {
      sent.push(JSON.parse(options.body));
      return {};
    }
    if (route === "/messages/alice" && sent.length) return [{
      ...message("chat-anexo-enviado", ""), sender_id: currentUser.id, attachment: {
        name: file.name, size: file.size, downloadUrl: "/api/messages/attachments/chat-anexo-enviado/download",
      },
    }];
    return [];
  });
  render(<Messages user={currentUser} initialContact={alice} onFlash={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Anexar arquivo" }));
  const dialog = screen.getByRole("dialog", { name: "Anexar dos meus arquivos" });
  fireEvent.click(await within(dialog).findByRole("button", { name: /Meu arquivo.png/ }));
  expect(screen.getByRole("group", { name: "Anexo selecionado" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
  expect(await screen.findByRole("button", { name: /Baixar Meu arquivo.png/ })).toBeTruthy();
  expect(sent).toEqual([{ to: "alice", text: "", attachmentFileId: file.id }]);
  expect(screen.queryByRole("group", { name: "Anexo selecionado" })).toBeNull();
});

it("keeps a local attachment on an upload failure and reuses its key on retry", async () => {
  const calls = [];
  const pending = deferred();
  const uploadPath = "/api/messages/upload";
  vi.stubGlobal("fetch", async (url, options) => {
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
    if (url === uploadPath) {
      calls.push({ key: options.headers.get("X-Upload-Key"), data: options.body });
      return calls.length === 1 ? pending.promise : json({}, 201);
    }
    return json([]);
  });
  render(<Messages user={currentUser} initialContact={alice} onFlash={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Anexar arquivo" }));
  const dialog = screen.getByRole("dialog", { name: "Anexar dos meus arquivos" });
  const file = new File(["rascunho"], "Arquivo do aparelho.txt", { type: "text/plain" });
  fireEvent.change(within(dialog).getByLabelText("Escolher arquivo do aparelho"), { target: { files: [file] } });
  expect(calls).toHaveLength(0);
  const selected = screen.getByRole("group", { name: "Anexo selecionado" });
  expect(within(selected).getByText(file.name)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
  expect(calls[0].data.get("file").name).toBe(file.name);
  expect(calls[0].data.get("to")).toBe("alice");
  await act(async () => pending.resolve(new Response(JSON.stringify({ error: "Falha temporária" }), { status: 503 })));
  expect(screen.getByRole("group", { name: "Anexo selecionado" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
  await waitFor(() => expect(screen.queryByRole("group", { name: "Anexo selecionado" })).toBeNull());
  expect(calls[0].key).toMatch(/^[a-f0-9]{32}$/);
  expect(calls[1].key).toBe(calls[0].key);
});

it("finds files shared in the open chat and filters sent vs. received without changing the draft", async () => {
  const calls = [];
  const received = { messageId: "arquivo-recebido", name: "Material antigo.pdf", size: 30, sent: false, createdAt: "2026-12-11T12:00:00Z" };
  const sent = { ...received, messageId: "arquivo-enviado", name: "Arquivo meu.txt", sent: true };
  api.mockImplementation(async (route, options) => {
    if (route === "/messages/alice/attachments/list") {
      const args = JSON.parse(options.body);
      calls.push([options.method, args]);
      return { files: args.direction === "received" ? [received] : [sent, received], nextCursor: null };
    }
    return [];
  });
  render(<Messages user={currentUser} initialContact={alice} onFlash={vi.fn()} />);
  const input = await screen.findByRole("textbox", { name: "Escreva uma mensagem" });
  fireEvent.change(input, { target: { value: "Rascunho não enviado" } });
  const trigger = screen.getByRole("button", { name: "Anexos", exact: true });
  trigger.focus();
  fireEvent.click(trigger);
  const dialog = screen.getByRole("dialog", { name: "Anexos da conversa" });
  expect(await within(dialog).findByText("Arquivo meu.txt")).toBeTruthy();
  fireEvent.change(within(dialog).getByRole("searchbox", { name: "Nome do arquivo" }), { target: { value: " material " } });
  fireEvent.change(within(dialog).getByRole("combobox", { name: "Mostrar" }), { target: { value: "received" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Filtrar" }));
  expect(await within(dialog).findByText("Material antigo.pdf")).toBeTruthy();
  expect(within(dialog).queryByText("Arquivo meu.txt")).toBeNull();
  expect(calls).toEqual([["POST", { query: "", direction: "all" }], ["POST", { query: "material", direction: "received" }]]);
  fireEvent.click(within(dialog).getByRole("button", { name: "Fechar" }));
  expect(input.value).toBe("Rascunho não enviado");
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Anexos", exact: true }));
});

it("filters gallery images, opens one on demand and restores the applied list and focus", async () => {
  const photo = { messageId: "photo", name: "Férias.png", size: 20, sent: false,
    createdAt: "2026-12-11T12:00:00Z", previewUrl: "/api/messages/attachments/photo/preview" };
  const doc = { ...photo, messageId: "text", name: "Notas.txt", previewUrl: undefined };
  const calls = [];
  api.mockImplementation(async (route, options) => {
    if (route !== "/messages/alice/attachments/list") return [];
    const filters = JSON.parse(options.body);
    calls.push(filters);
    return { files: filters.kind === "images" ? [photo] : [photo, doc], nextCursor: null };
  });
  request.mockResolvedValue(new Response(new Blob(["image"], { type: "image/png" })));
  render(<Messages user={currentUser} initialContact={alice} onFlash={vi.fn()} />);
  const attachments = await screen.findByRole("button", { name: "Anexos", exact: true });
  attachments.focus();
  fireEvent.click(attachments);
  const gallery = screen.getByRole("dialog", { name: "Anexos da conversa" });
  expect(await within(gallery).findByText(doc.name)).toBeTruthy();
  fireEvent.change(within(gallery).getByRole("searchbox"), { target: { value: "ferias" } });
  fireEvent.change(within(gallery).getByRole("combobox", { name: "Tipo" }), { target: { value: "images" } });
  fireEvent.click(within(gallery).getByRole("button", { name: "Filtrar" }));
  const launch = await within(gallery).findByRole("button", { name: `Visualizar ${photo.name}` });
  expect(within(gallery).queryByText(doc.name)).toBeNull();
  expect(request.mock.calls).toHaveLength(0);
  fireEvent.click(launch);
  const viewer = screen.getByRole("dialog", { name: "Prévia da imagem" });
  expect(screen.getAllByRole("dialog")).toEqual([viewer]);
  expect(await within(viewer).findByRole("img", { name: photo.name })).toBeTruthy();
  fireEvent.keyDown(viewer, { key: "Escape" });
  expect(screen.getAllByRole("dialog")).toEqual([gallery]);
  expect(within(gallery).getByRole("searchbox").value).toBe("ferias");
  expect(within(gallery).getByRole("combobox", { name: "Tipo" }).value).toBe("images");
  expect(document.activeElement).toBe(launch);
  expect(calls).toEqual([{ query: "", direction: "all" }, { query: "ferias", direction: "all", kind: "images" }]);
  fireEvent.click(within(gallery).getByRole("button", { name: "Fechar" }));
  expect(document.activeElement).toBe(attachments);
});

it("previews a chat photo only on demand, then rechecks access when reopened", async () => {
  const file = { name: "Foto no chat.png", size: 20,
    previewUrl: "/api/messages/attachments/foto/preview", downloadUrl: "/api/messages/attachments/foto/download" };
  api.mockImplementation(async (route) => route === "/messages/alice" ? [
    { ...message("foto", ""), attachment: file },
    { ...message("texto", ""), attachment: { name: "Notas.txt", size: 4 } },
  ] : []);
  request.mockResolvedValueOnce(new Response(new Blob(["image"], { type: "image/png" })))
    .mockResolvedValueOnce(new Response(JSON.stringify({ error: "Anexo indisponível nesta conversa." }), { status: 404 }));
  render(<Messages user={currentUser} initialContact={alice} onFlash={vi.fn()} />);
  const launch = await screen.findByRole("button", { name: "Visualizar Foto no chat.png" });
  expect(screen.queryByRole("button", { name: "Visualizar Notas.txt" })).toBeNull();
  expect(request.mock.calls).toHaveLength(0);
  const composer = screen.getByRole("textbox", { name: "Escreva uma mensagem" });
  fireEvent.change(composer, { target: { value: "Rascunho que fica no chat" } });
  launch.focus();
  fireEvent.click(launch);
  let viewer = screen.getByRole("dialog", { name: "Prévia da imagem" });
  expect(await within(viewer).findByRole("img", { name: file.name })).toBeTruthy();
  fireEvent.keyDown(viewer, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(launch);
  expect(composer.value).toBe("Rascunho que fica no chat");
  fireEvent.click(launch);
  viewer = screen.getByRole("dialog", { name: "Prévia da imagem" });
  expect((await within(viewer).findByRole("alert")).textContent).toContain("Anexo indisponível");
  expect(within(viewer).queryByRole("img")).toBeNull();
  expect(request.mock.calls.map(([url, options]) => [url, options.cache]))
    .toEqual([[file.previewUrl, "no-store"], [file.previewUrl, "no-store"]]);
});

it("toggles alerts for one chat without losing the draft", async () => {
  let muted = false;
  const changes = [];
  api.mockImplementation(async (route, options) => {
    if (route === "/conversations") return [{ ...alice, muted }, bruno];
    if (route === "/conversations/alice/mute") {
      changes.push(options.method);
      muted = options.method === "PUT";
    }
    return [];
  });
  render(<Messages user={currentUser} onFlash={vi.fn()} />);
  const list = screen.getByRole("region", { name: "Conversas" });
  fireEvent.click(await within(list).findByRole("button", { name: /Alice/ }));
  const composer = screen.getByRole("textbox", { name: "Escreva uma mensagem" });
  fireEvent.change(composer, { target: { value: "Continuo escrevendo" } });
  fireEvent.click(screen.getByRole("button", { name: "Opções da conversa" }));
  fireEvent.click(screen.getByRole("button", { name: "Silenciar avisos", exact: true }));
  const reactivate = await screen.findByRole("button", { name: "Reativar avisos", exact: true });
  expect(within(list).getByRole("button", { name: /Alice.*Silenciada/ })).toBeTruthy();
  expect(within(list).getByRole("button", { name: /Bruno/ }).textContent).not.toContain("Silenciada");
  expect(screen.getByRole("button", { name: "Enviar", exact: true }).disabled).toBe(false);
  fireEvent.click(reactivate);
  await screen.findByRole("button", { name: "Silenciar avisos", exact: true });
  expect(within(list).queryByText("Silenciada")).toBeNull();
  expect(composer.value).toBe("Continuo escrevendo");
  expect(changes).toEqual(["PUT", "DELETE"]);
});

it("pins and unpins a conversation without losing the draft and keeps the server order", async () => {
  let pinned = false;
  const changes = [];
  api.mockImplementation(async (route, options) => {
    if (route === "/conversations") return pinned ? [{ ...alice, pinned }, bruno] : [bruno, { ...alice, pinned }];
    if (route === "/conversations/alice/pin") {
      changes.push(options.method);
      pinned = options.method === "PUT";
    }
    return [];
  });
  render(<Messages user={currentUser} onFlash={vi.fn()} />);
  const list = screen.getByRole("region", { name: "Conversas" });
  fireEvent.click(await within(list).findByRole("button", { name: /Alice/ }));
  const composer = screen.getByRole("textbox", { name: "Escreva uma mensagem" });
  fireEvent.change(composer, { target: { value: "Ainda não enviei" } });
  fireEvent.click(screen.getByRole("button", { name: "Opções da conversa" }));
  fireEvent.click(screen.getByRole("button", { name: "Fixar conversa", exact: true }));
  const unpin = await screen.findByRole("button", { name: "Desafixar conversa", exact: true });
  expect(within(list).getAllByRole("button").filter((node) => node.hasAttribute("aria-pressed"))[0].textContent).toContain("Alice");
  expect(within(list).getByText("Fixada")).toBeTruthy();
  fireEvent.click(unpin);
  await screen.findByRole("button", { name: "Fixar conversa", exact: true });
  expect(within(list).queryByText("Fixada")).toBeNull();
  expect(within(list).getAllByRole("button").filter((node) => node.hasAttribute("aria-pressed"))[0].textContent).toContain("Bruno");
  expect(composer.value).toBe("Ainda não enviei");
  expect(changes).toEqual(["PUT", "DELETE"]);
});

it("groups chat actions in one dialog while leaving search and attachments in the header", async () => {
  api.mockImplementation(async (route) => route === "/conversations" ? [alice] : []);
  render(<Messages user={currentUser} initialContact={alice} onFlash={vi.fn()} />);
  await screen.findByRole("region", { name: "Histórico da conversa" });
  expect(screen.getByRole("button", { name: "Buscar na conversa" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Anexos", exact: true })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Bloquear mensagens" })).toBeNull();
  const trigger = screen.getByRole("button", { name: "Opções da conversa" });
  trigger.focus();
  fireEvent.click(trigger);
  const dialog = screen.getByRole("dialog", { name: "Opções da conversa" });
  expect(await within(dialog).findByRole("button", { name: "Fixar conversa" })).toBeTruthy();
  expect(within(dialog).getByRole("button", { name: "Silenciar avisos" })).toBeTruthy();
  expect(within(dialog).getByRole("button", { name: "Bloquear mensagens" })).toBeTruthy();
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(trigger);
});

it("reads a quoted message outside the loaded history without resetting the active draft", async () => {
  const original = { ...message("old", "Começo da frase\nContinuação da mensagem original"), attachment: { unavailable: true } };
  const quote = { ...message("new", "Resposta de hoje"), replyTo: { id: original.id, senderId: alice.id, excerpt: "Começo da frase…" } };
  const calls = [];
  api.mockImplementation(async (route, options) => {
    if (route === "/messages/alice") return [quote];
    if (route === "/messages/alice/original/old") {
      calls.push(options);
      return original;
    }
    return [];
  });
  render(<Messages user={currentUser} initialContact={alice} onFlash={vi.fn()} />);
  const button = await screen.findByRole("button", { name: /Abrir mensagem original de Alice/ });
  const composer = screen.getByRole("textbox", { name: "Escreva uma mensagem" });
  fireEvent.change(composer, { target: { value: "Meu próximo texto" } });
  expect(calls).toHaveLength(0);
  button.focus();
  fireEvent.click(button);
  const dialog = screen.getByRole("dialog", { name: "Mensagem original" });
  expect((await within(dialog).findByText(/Continuação da mensagem original/)).textContent).toBe(original.text);
  expect(within(dialog).getByText("Anexo indisponível")).toBeTruthy();
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(button);
  expect(composer.value).toBe("Meu próximo texto");
  expect(calls).toHaveLength(1);
  expect(calls[0].cache).toBe("no-store");
  expect(calls[0].signal.aborted).toBe(true);
});

it("opens chat audio from the message or the audio filter in Attachments", async () => {
  const attachment = { name: "Aula falada.wav", size: 20, previewKind: "audio",
    previewUrl: "/api/messages/attachments/audio/preview" };
  const filters = [];
  api.mockImplementation(async (route, options) => {
    if (route === "/messages/alice") return [{ ...message("audio", ""), attachment }];
    if (route === "/messages/alice/attachments/list") {
      const filter = JSON.parse(options.body);
      filters.push(filter);
      return { files: [{ ...attachment, messageId: "audio", createdAt: "2026-12-11T12:00:00Z", sent: false }], nextCursor: null };
    }
    return [];
  });
  request.mockImplementation(async () => new Response(new Blob(["audio"], { type: "audio/wav" })));
  render(<Messages user={currentUser} initialContact={alice} onFlash={vi.fn()} />);
  const messageButton = await screen.findByRole("button", { name: "Ouvir Aula falada.wav" });
  expect(request.mock.calls).toHaveLength(0);
  fireEvent.click(messageButton);
  let viewer = screen.getByRole("dialog", { name: "Prévia do áudio" });
  expect((await within(viewer).findByLabelText(attachment.name)).autoplay).toBe(false);
  fireEvent.click(within(viewer).getByRole("button", { name: "Fechar prévia" }));
  fireEvent.click(screen.getByRole("button", { name: "Anexos", exact: true }));
  const gallery = screen.getByRole("dialog", { name: "Anexos da conversa" });
  await within(gallery).findByRole("button", { name: "Ouvir Aula falada.wav" });
  fireEvent.change(within(gallery).getByRole("combobox", { name: "Tipo" }), { target: { value: "audio" } });
  fireEvent.click(within(gallery).getByRole("button", { name: "Filtrar" }));
  const galleryButton = await within(gallery).findByRole("button", { name: "Ouvir Aula falada.wav" });
  fireEvent.click(galleryButton);
  viewer = screen.getByRole("dialog", { name: "Prévia do áudio" });
  expect(await within(viewer).findByLabelText(attachment.name)).toBeTruthy();
  fireEvent.keyDown(viewer, { key: "Escape" });
  expect(document.activeElement).toBe(galleryButton);
  expect(within(gallery).getByRole("combobox", { name: "Tipo" }).value).toBe("audio");
  expect(filters.at(-1).kind).toBe("audio");
  expect(request.mock.calls.map(([url]) => url)).toEqual([attachment.previewUrl, attachment.previewUrl]);
});

it("shares a clean profile link and opens the intended profile after login", async () => {
  window.history.replaceState(null, "", "/?profile=Alice&from=invite");
  api.mockImplementation(async (route) => {
    if (route === "/auth/login") return { user: currentUser, token: "session" };
    if (route === "/users/alice") return { ...alice, publicProfile: true, bio: "Bio da Alice no perfil compartilhado" };
    return [];
  });
  render(<Root />);
  expect(await screen.findByText("Entre ou crie uma conta para abrir o perfil compartilhado.")).toBeTruthy();
  expect(api.mock.calls.some(([route]) => route === "/users/alice")).toBe(false);
  fireEvent.change(screen.getByPlaceholderText("Email"), { target: { value: "me@example.com" } });
  fireEvent.change(screen.getByPlaceholderText("Senha"), { target: { value: "test-secret" } });
  fireEvent.click(screen.getByRole("button", { name: "Continuar" }));
  await screen.findByText("Bio da Alice no perfil compartilhado");
  fireEvent.click(screen.getByRole("button", { name: "Compartilhar perfil" }));
  const dialog = screen.getByRole("dialog", { name: "Compartilhar perfil" });
  expect(within(dialog).getByRole("textbox", { name: "Link do perfil" }).value).toBe("http://localhost:5173/?profile=alice");
  fireEvent.click(within(dialog).getByRole("button", { name: "Copiar link" }));
  expect(await within(dialog).findByText("Link selecionado. Copie pelo menu do aparelho.")).toBeTruthy();
  fireEvent.click(within(dialog).getByRole("button", { name: "Fechar" }));
  fireEvent.click(screen.getByRole("button", { name: "Ir para o Feed" }));
  await screen.findByRole("heading", { name: "Seu feed" });
  expect(window.location.search).toBe("?from=invite");
});

it("handles unavailable and invalid shared profiles without showing private details", async () => {
  localStorage.setItem("datatree_token", "session");
  vi.stubGlobal("fetch", async (url) => {
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
    if (url === "/api/me") return json(currentUser);
    if (url.startsWith("/api/users/")) return json({ error: "Perfil não encontrado." }, 404);
    return json([]);
  });
  window.history.replaceState(null, "", "/?profile=alice");
  const valid = render(<Root />);
  await screen.findByRole("alert");
  expect(screen.getByText("Perfil não encontrado ou privado.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Compartilhar perfil" })).toBeNull();
  valid.unmount();
  window.history.replaceState(null, "", "/?profile=https%3A%2F%2Fexample.org");
  render(<Root />);
  expect(await screen.findByText("Esse link de perfil não é válido.")).toBeTruthy();
});

it("creates a private collection, moves a saved post, and deletes only the collection", async () => {
  localStorage.setItem("datatree_token", "session");
  const collection = { id: "study", name: "Estudo" };
  let membership = null;
  let made = false;
  api.mockImplementation(async (route, options) => {
    if (route === "/me") return currentUser;
    if (route === "/bookmark-collections") {
      if (options.method === "POST") { made = true; return collection; }
      return made ? [collection] : [];
    }
    if (route === "/bookmark-collections/study") { made = false; membership = null; return null; }
    if (route === "/bookmarks/paper/collection") {
      membership = JSON.parse(options.body).collectionId;
      return { collectionId: membership };
    }
    if (route === "/bookmarks" || route === "/bookmarks?collection=study") return {
      posts: route === "/bookmarks" || membership === "study" ? [{
        id: "paper", content: "Publicação salva para estudar", author: alice, bookmarked: true,
        collectionId: membership, createdAt: "2026-12-11T12:00:00Z", likes: 0, comments: 0,
      }] : [], nextCursor: null,
    };
    return [];
  });
  render(<Root />);
  await screen.findByRole("heading", { name: "Seu feed" });
  fireEvent.click(screen.getByRole("button", { name: "Salvos", exact: true }));
  await screen.findByText("Publicação salva para estudar");
  fireEvent.click(screen.getByRole("button", { name: "Nova coleção" }));
  const add = screen.getByRole("dialog", { name: "Nova coleção" });
  fireEvent.change(within(add).getByRole("textbox", { name: "Nome da coleção" }), { target: { value: "Estudo" } });
  fireEvent.click(within(add).getByRole("button", { name: "Criar coleção" }));
  const move = await screen.findByRole("combobox", { name: "Mover para coleção" });
  fireEvent.change(move, { target: { value: collection.id } });
  await waitFor(() => expect(move.value).toBe(collection.id));
  fireEvent.change(screen.getByRole("combobox", { name: "Ver coleção" }), { target: { value: collection.id } });
  await screen.findByText("Publicação salva para estudar");
  fireEvent.click(screen.getByRole("button", { name: "Gerenciar coleção" }));
  const manage = screen.getByRole("dialog", { name: "Gerenciar coleção" });
  fireEvent.click(within(manage).getByRole("button", { name: "Excluir coleção" }));
  fireEvent.click(within(manage).getByRole("button", { name: "Excluir só a coleção" }));
  await screen.findByText("Publicação salva para estudar");
  expect(screen.getByRole("combobox", { name: "Ver coleção" }).value).toBe("all");
  expect(screen.queryByRole("option", { name: "Estudo" })).toBeNull();
});

it("searches saved posts in the selected collection and clears back to that collection", async () => {
  localStorage.setItem("datatree_token", "session");
  const row = (id, content) => ({
    id, content, author: alice, bookmarked: true, createdAt: "2026-12-11T12:00:00Z", likes: 0, comments: 0,
  });
  const result = row("match", "Revisão de álgebra salva");
  const unrelated = row("different", "Publicação sem relação");
  const requests = [];
  api.mockImplementation(async (path, options) => {
    if (path === "/me") return currentUser;
    if (path === "/bookmark-collections") return [{ id: "math", name: "Matemática" }];
    if (path.startsWith("/bookmarks?") || path === "/bookmarks") return { posts: [result, unrelated], nextCursor: null };
    if (path === "/bookmarks/search") {
      requests.push([options.method, JSON.parse(options.body)]);
      return { posts: [result], nextCursor: null };
    }
    return [];
  });
  render(<Root />);
  await screen.findByRole("heading", { name: "Seu feed" });
  fireEvent.click(screen.getByRole("button", { name: "Salvos", exact: true }));
  await within(screen.getByRole("combobox", { name: "Ver coleção" })).findByRole("option", { name: "Matemática" });
  fireEvent.change(screen.getByRole("combobox", { name: "Ver coleção" }), { target: { value: "math" } });
  await screen.findByText(unrelated.content);
  const form = screen.getByRole("search", { name: "Busca nos salvos" });
  const input = within(form).getByRole("searchbox", { name: "Buscar nos salvos" });
  fireEvent.change(input, { target: { value: " algebra " } });
  fireEvent.click(within(form).getByRole("button", { name: "Buscar", exact: true }));
  await screen.findByText(result.content);
  expect(screen.queryByText(unrelated.content)).toBeNull();
  expect(requests).toEqual([["POST", { query: "algebra", collection: "math" }]]);
  expect(window.location.search).toBe("");
  fireEvent.click(within(form).getByRole("button", { name: "Limpar busca" }));
  await screen.findByText(unrelated.content);
  expect(screen.getByRole("combobox", { name: "Ver coleção" }).value).toBe("math");
  expect(document.activeElement).toBe(input);
});

it("adds an accessible image description in the editor and updates the displayed image name", async () => {
  const file = { id: "photo", type: "image/png", name: "photo.png", previewUrl: "/api/files/photo/preview", size: 100 };
  const post = { id: "alt-post", author: currentUser, content: "Texto existente", editVersion: 0, file, likes: 0,
    comments: 0, createdAt: "2026-12-11T12:00:00Z", imageAlt: "Uma foto sem detalhes" };
  const newAlt = "Dois alunos seguram uma maquete azul.";
  request.mockImplementation(async () => new Response(new Blob(["image"], { type: "image/png" })));
  const updates = [];
  api.mockImplementation(async (route, options) => {
    if (route === "/posts/alt-post" && options.method === "PATCH") {
      updates.push(JSON.parse(options.body));
      return { ...post, imageAlt: newAlt, editedAt: "2026-12-11T12:05:00Z", editVersion: 1 };
    }
    return {};
  });
  render(<Post post={post} currentUserId={currentUser.id} onFlash={vi.fn()} />);
  expect(await screen.findByRole("img", { name: post.imageAlt })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Editar publicação" }));
  const dialog = screen.getByRole("dialog", { name: "Editar publicação" });
  fireEvent.change(within(dialog).getByRole("textbox", { name: /Descrição da imagem/ }), { target: { value: newAlt } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Salvar edição" }));
  expect(await screen.findByRole("img", { name: newAlt })).toBeTruthy();
  expect(updates).toEqual([{ content: post.content, imageAlt: newAlt, editVersion: 0 }]);
});

it("opens followers and following from the profile, then opens a person from the list", async () => {
  localStorage.setItem("datatree_token", "session");
  api.mockImplementation(async (path) => {
    if (path === "/me") return { ...currentUser, followers: 1, following: 1 };
    if (path === "/users/me/network?direction=followers") return { people: [alice], nextCursor: null };
    if (path === "/users/me/network?direction=following") return { people: [bruno], nextCursor: null };
    if (path === "/users/bruno") return { ...bruno, bio: "Perfil aberto pela lista de pessoas", publicProfile: true };
    return [];
  });
  render(<Root />);
  await screen.findByRole("heading", { name: "Seu feed" });
  fireEvent.click(screen.getByRole("button", { name: "Eu · Abrir meu perfil" }));
  fireEvent.click(screen.getByRole("button", { name: "Ver 1 seguidor" }));
  const list = screen.getByRole("dialog", { name: "Rede do perfil" });
  expect(await within(list).findByRole("button", { name: /Alice/ })).toBeTruthy();
  fireEvent.click(within(list).getByRole("button", { name: "Seguindo", exact: true }));
  const person = await within(list).findByRole("button", { name: /Bruno/ });
  expect(within(list).queryByRole("button", { name: /Alice/ })).toBeNull();
  fireEvent.click(person);
  await screen.findByText("Perfil aberto pela lista de pessoas");
  expect(screen.queryByRole("dialog", { name: "Rede do perfil" })).toBeNull();
});

it("mutes a person from their profile and restores them from Settings", async () => {
  localStorage.setItem("datatree_token", "session");
  window.history.replaceState(null, "", "/?profile=alice");
  let muted = false;
  api.mockImplementation(async (route, options) => {
    if (route === "/me") return currentUser;
    if (route === "/users/alice") return { ...alice, publicProfile: true, isFollowing: true, feedMuted: muted };
    if (route === "/me/feed-mutes/alice") {
      muted = options.method === "PUT";
      return { feedMuted: muted };
    }
    if (route === "/me/feed-mutes") return muted ? [alice] : [];
    if (route === "/me/message-privacy") return { policy: "everyone", blocked: [] };
    if (route === "/me/notification-preferences") return { like: true, comment: true, repost: true, follow: true, message: true };
    return [];
  });
  render(<Root />);
  fireEvent.click(await screen.findByRole("button", { name: "Silenciar no Feed" }));
  await screen.findByRole("button", { name: "Voltar a mostrar no Feed", exact: true });
  expect(screen.getByRole("button", { name: "Deixar de seguir" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Configurações/ }));
  const settings = screen.getByRole("region", { name: "Perfis silenciados no Feed" });
  fireEvent.click(await within(settings).findByRole("button", { name: "Voltar a mostrar @alice no Feed" }));
  expect(await within(settings).findByText("Nenhum perfil silenciado.")).toBeTruthy();
  expect(muted).toBe(false);
});

it("replies inside the correct comment thread and cancels a reply without erasing text", async () => {
  const post = { id: "thread-post", author: currentUser, content: "Discussão sobre a aula", likes: 0, comments: 2, createdAt: "2026-12-11T12:00:00Z" };
  const comments = [
    { id: "root-a", user: alice, text: "Pergunta da Alice", parentId: null },
    { id: "root-b", user: bruno, text: "Outro comentário do Bruno", parentId: null },
  ];
  const bodySent = [];
  api.mockImplementation(async (route, options) => {
    if (route === "/posts/thread-post/comments") {
      if (options.method === "POST") {
        const body = JSON.parse(options.body);
        bodySent.push(body);
        comments.push({ id: "reply-c", user: currentUser, ...body });
        return {};
      }
      return comments;
    }
    return {};
  });
  render(<Post post={post} currentUserId={currentUser.id} onFlash={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Comentários (2)" }));
  await screen.findByText("Pergunta da Alice");
  const draft = screen.getByPlaceholderText("Escreva um comentário…");
  fireEvent.change(draft, { target: { value: "Resposta da aula" } });
  const reply = screen.getByRole("button", { name: "Responder ao comentário de Alice" });
  fireEvent.click(reply);
  const preview = screen.getByRole("group", { name: "Resposta a comentário" });
  expect(document.activeElement).toBe(screen.getByPlaceholderText("Escreva sua resposta…"));
  fireEvent.click(within(preview).getByRole("button", { name: "Cancelar resposta" }));
  expect(draft.value).toBe("Resposta da aula");
  fireEvent.click(reply);
  fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
  const children = await screen.findByRole("list", { name: "Respostas ao comentário" });
  expect(within(children).getByText("Resposta da aula")).toBeTruthy();
  expect(children.closest(".comment-thread").textContent).toContain("Pergunta da Alice");
  expect(bodySent).toEqual([{ text: "Resposta da aula", parentId: "root-a" }]);
  expect(screen.getByRole("button", { name: "Comentários (3)" })).toBeTruthy();
});

it("preserves an edited comment draft after a conflict and keeps replies in place", async () => {
  const post = { id: "edit-thread", author: alice, content: "Discussão editável", likes: 0, comments: 2, createdAt: "2026-12-11T12:00:00Z" };
  let root = { id: "own-comment", user: currentUser, text: "Texto do meu comentário", parentId: null, editVersion: 0 };
  const child = { id: "child-comment", user: bruno, text: "Resposta do Bruno que fica", parentId: root.id };
  const edits = [];
  vi.stubGlobal("fetch", async (url, options) => {
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status });
    if (url === "/api/posts/edit-thread/comments/own-comment" && options.method === "PATCH") {
      const body = JSON.parse(options.body);
      edits.push(body);
      if (edits.length === 1) {
        root = { ...root, text: "Versão remota", editVersion: 1 };
        return json({ code: "COMMENT_EDIT_CONFLICT", error: "Mudou em outra aba." }, 409);
      }
      root = { ...root, text: body.text, editVersion: 2, editedAt: "2026-12-11T12:02:00Z" };
      return json(root);
    }
    if (url === "/api/posts/edit-thread/comments") return json([root, child]);
    return json({});
  });
  render(<Post post={post} currentUserId={currentUser.id} onFlash={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Comentários (2)" }));
  fireEvent.click(await screen.findByRole("button", { name: "Editar meu comentário" }));
  const editor = screen.getByRole("textbox", { name: "Editar comentário" });
  fireEvent.change(editor, { target: { value: "Minha correção" } });
  fireEvent.click(screen.getByRole("button", { name: "Salvar comentário" }));
  await screen.findByText("Mudou em outra aba.");
  expect(editor.value).toBe("Minha correção");
  fireEvent.click(screen.getByRole("button", { name: "Ver versão atual" }));
  await screen.findByText("Versão atual: Versão remota");
  fireEvent.click(screen.getByRole("button", { name: "Salvar comentário" }));
  await screen.findByText("Minha correção");
  expect(screen.getByText(/Editado/)).toBeTruthy();
  expect(within(screen.getByRole("list", { name: "Respostas ao comentário" })).getByText(child.text)).toBeTruthy();
  expect(edits).toEqual([{ text: "Minha correção", editVersion: 0 }, { text: "Minha correção", editVersion: 1 }]);
});

it("opens a photo at two sizes, preserves its accessible text, and restores focus after Escape", async () => {
  request.mockImplementation(async () => new Response(new Blob(["image"], { type: "image/png" })));
  const file = { name: "atividade.png", previewUrl: "/api/files/photo/preview", downloadUrl: "/api/files/photo/download" };
  const alt = "Grupo de estudantes diante da bancada";
  render(<ProtectedImage file={file} imageAlt={alt} />);
  expect(await screen.findByRole("img", { name: alt })).toBeTruthy();
  const trigger = screen.getByRole("button", { name: "Ampliar imagem" });
  trigger.focus();
  fireEvent.click(trigger);
  const dialog = screen.getByRole("dialog", { name: "Imagem da publicação" });
  expect(within(dialog).getByRole("img", { name: alt })).toBeTruthy();
  expect(within(dialog).getByRole("button", { name: "Ajustar à tela" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(within(dialog).getByRole("button", { name: "Tamanho original" }));
  expect(within(dialog).getByRole("button", { name: "Tamanho original" }).getAttribute("aria-pressed")).toBe("true");
  expect(within(dialog).getByLabelText("Área da imagem").getAttribute("data-original")).toBe("true");
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(screen.queryByRole("dialog", { name: "Imagem da publicação" })).toBeNull();
  expect(document.activeElement).toBe(trigger);
});

it("confirms deleting a comment, removes its text, and leaves the existing replies", async () => {
  const post = { id: "deletes-thread", author: alice, content: "Discussão revisada", likes: 0, comments: 2, createdAt: "2026-12-11T12:00:00Z" };
  let root = { id: "own-hidden-comment", user: currentUser, text: "Meu texto vai sumir", parentId: null };
  const answer = { id: "child-visible", user: bruno, text: "A resposta permanece", parentId: root.id };
  let deletions = 0;
  vi.stubGlobal("fetch", async (url, options) => {
    if (url === "/api/posts/deletes-thread/comments/own-hidden-comment" && options.method === "DELETE") {
      deletions++;
      root = { id: root.id, deleted: true, parentId: null };
      return new Response(null, { status: 204 });
    }
    const data = url === "/api/posts/deletes-thread/comments" ? [root, answer] : {};
    return new Response(JSON.stringify(data));
  });
  render(<Post post={post} currentUserId={currentUser.id} onFlash={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Comentários (2)" }));
  fireEvent.click(await screen.findByRole("button", { name: "Apagar meu comentário" }));
  const prompt = screen.getByRole("group", { name: "Apagar comentário" });
  expect(deletions).toBe(0);
  fireEvent.click(within(prompt).getByRole("button", { name: "Cancelar" }));
  expect(screen.getByText("Meu texto vai sumir")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Apagar meu comentário" }));
  fireEvent.click(screen.getByRole("button", { name: "Apagar comentário", exact: true }));
  expect(await screen.findByText("Comentário apagado.")).toBeTruthy();
  expect(screen.queryByText("Meu texto vai sumir")).toBeNull();
  expect(within(screen.getByRole("list", { name: "Respostas ao comentário" })).getByText(answer.text)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Comentários (1)" })).toBeTruthy();
});

it("offers to refresh the current feed without replacing posts or clearing the composer", async () => {
  localStorage.setItem("datatree_token", "session");
  const post = (id, content) => ({ id, content, author: alice, comments: 0, likes: 0, createdAt: "2026-12-11T12:00:00Z" });
  const first = post("first-feed", "Post visto antes");
  const fresh = post("new-feed", "Post novo que apareceu");
  let incoming = false;
  let reloads = 0;
  vi.stubGlobal("fetch", async (url) => {
    const json = (data, headers) => new Response(JSON.stringify(data), { headers });
    if (url === "/api/me") return json(currentUser);
    if (url === "/api/feed/head") return json({ head: incoming ? "newest" : "previous" });
    if (url === "/api/feed") {
      reloads++;
      return json(incoming ? [fresh, first] : [first], { "X-Feed-Head": incoming ? "newest" : "previous" });
    }
    return json([]);
  });
  render(<Root />);
  await screen.findByText(first.content);
  const input = screen.getByPlaceholderText("Compartilhe algo com sua rede…");
  fireEvent.change(input, { target: { value: "Escrevendo sem publicar" } });
  incoming = true;
  window.dispatchEvent(new window.Event("focus"));
  await screen.findByText("Há mudanças no topo do Feed.");
  expect(screen.queryByText(fresh.content)).toBeNull();
  expect(reloads).toBe(1);
  fireEvent.click(screen.getByRole("button", { name: "Atualizar Feed" }));
  await screen.findByText(fresh.content);
  expect(screen.queryByText("Há mudanças no topo do Feed.")).toBeNull();
  expect(input.value).toBe("Escrevendo sem publicar");
  expect(reloads).toBe(2);
});

it("preserves text, image and description when navigating away from the feed", async () => {
  localStorage.setItem("datatree_token", "session");
  const photo = { id: "composing-photo", name: "Imagem do rascunho.png", type: "image/png", size: 20, visibility: "private" };
  api.mockImplementation(async (route) => {
    if (route === "/me") return currentUser;
    if (route === "/me/post-draft") return { draft: null };
    if (route === "/files") return [photo];
    return [];
  });
  render(<Root />);
  const input = await screen.findByPlaceholderText("Compartilhe algo com sua rede…");
  fireEvent.change(input, { target: { value: "Texto não enviado" } });
  await screen.findByRole("option", { name: photo.name });
  fireEvent.change(screen.getByRole("combobox", { name: /Anexar arquivo/ }), { target: { value: photo.id } });
  fireEvent.change(screen.getByRole("textbox", { name: /Descrição da imagem/ }), { target: { value: "Uma foto de atividade" } });
  fireEvent.click(screen.getByRole("button", { name: "Explorar", exact: true }));
  await screen.findByRole("heading", { name: "Explore" });
  fireEvent.click(screen.getByRole("button", { name: "Feed", exact: true }));
  expect((await screen.findByPlaceholderText("Compartilhe algo com sua rede…")).value).toBe("Texto não enviado");
  expect((await screen.findByRole("textbox", { name: /Descrição da imagem/ })).value).toBe("Uma foto de atividade");
  expect(screen.getByRole("combobox", { name: /Anexar arquivo/ }).value).toBe(photo.id);
  expect(api.mock.calls.some(([, options]) => /POST|PUT|PATCH|DELETE/.test(options?.method || ""))).toBe(false);
});

it("keeps the resumed revision and prevents a duplicate send after leaving and returning", async () => {
  localStorage.setItem("datatree_token", "session");
  const saved = { revision: "saved-revision", fileId: null, content: "Rascunho retomado" };
  const pending = deferred();
  const sends = [];
  api.mockImplementation(async (route, options) => {
    if (route === "/me") return currentUser;
    if (route === "/me/post-draft") return { draft: saved };
    if (route === "/posts") {
      sends.push(JSON.parse(options.body));
      return pending.promise;
    }
    return [];
  });
  render(<Root />);
  fireEvent.click(await screen.findByRole("button", { name: "Retomar rascunho" }));
  fireEvent.click(screen.getByRole("button", { name: "Explorar", exact: true }));
  fireEvent.click(screen.getByRole("button", { name: "Feed", exact: true }));
  const input = screen.getByPlaceholderText("Compartilhe algo com sua rede…");
  expect(input.value).toBe(saved.content);
  fireEvent.click(screen.getByRole("button", { name: "Publicar", exact: true }));
  fireEvent.click(screen.getByRole("button", { name: "Explorar", exact: true }));
  fireEvent.click(screen.getByRole("button", { name: "Feed", exact: true }));
  const working = screen.getByRole("button", { name: "Publicando…" });
  expect(working.disabled).toBe(true);
  fireEvent.click(working);
  expect(sends).toEqual([{ content: saved.content, fileId: null, draftRevision: saved.revision }]);
  await act(async () => pending.resolve({ id: "só-uma-publicação" }));
  await waitFor(() => expect(screen.getByPlaceholderText("Compartilhe algo com sua rede…").value).toBe(""));
});

it("keeps separate unsent chats, including a reply and file, through navigation", async () => {
  localStorage.setItem("datatree_token", "session");
  const original = message("alice-original", "Recado para responder");
  const file = { id: "photo-draft", name: "Arquivo separado.txt", size: 20 };
  api.mockImplementation(async (route) => {
    if (route === "/me") return currentUser;
    if (route === "/conversations") return [alice, bruno];
    if (route === "/messages/alice") return [original];
    if (route === "/files") return [file];
    return [];
  });
  render(<Root />);
  await screen.findByRole("heading", { name: "Seu feed" });
  fireEvent.click(screen.getByRole("button", { name: "Mensagens", exact: true }));
  fireEvent.click(await screen.findByRole("button", { name: /Alice/ }));
  const composer = () => screen.getByRole("textbox", { name: "Escreva uma mensagem" });
  fireEvent.change(composer(), { target: { value: "Texto só para Alice" } });
  fireEvent.click(await screen.findByRole("button", { name: "Responder mensagem de Alice" }));
  fireEvent.click(screen.getByRole("button", { name: "Anexar arquivo", exact: true }));
  fireEvent.click(await screen.findByRole("button", { name: /Arquivo separado.txt/ }));
  fireEvent.click(screen.getByRole("button", { name: /Bruno/ }));
  expect(composer().value).toBe("");
  expect(screen.queryByRole("group", { name: "Resposta selecionada" })).toBeNull();
  expect(screen.queryByRole("group", { name: "Anexo selecionado" })).toBeNull();
  fireEvent.change(composer(), { target: { value: "Texto só para Bruno" } });

  fireEvent.click(screen.getByRole("button", { name: "Feed", exact: true }));
  fireEvent.click(screen.getByRole("button", { name: "Mensagens", exact: true }));
  fireEvent.click(await screen.findByRole("button", { name: /Alice.*Rascunho/ }));
  expect(composer().value).toBe("Texto só para Alice");
  expect(within(screen.getByRole("group", { name: "Resposta selecionada" })).getByText(original.text)).toBeTruthy();
  expect(within(screen.getByRole("group", { name: "Anexo selecionado" })).getByText(file.name)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Bruno.*Rascunho/ }));
  expect(composer().value).toBe("Texto só para Bruno");
  expect(api.mock.calls.some(([route, options]) => route === "/messages" && options?.method === "POST")).toBe(false);
});

it("keeps one chat send in flight across navigation and only clears the confirmed draft", async () => {
  localStorage.setItem("datatree_token", "session");
  const pending = deferred();
  let sent = 0;
  api.mockImplementation(async (route, options) => {
    if (route === "/me") return currentUser;
    if (route === "/conversations") return [alice];
    if (route === "/messages" && options.method === "POST") {
      sent++;
      return pending.promise;
    }
    return [];
  });
  render(<Root />);
  await screen.findByRole("heading", { name: "Seu feed" });
  fireEvent.click(screen.getByRole("button", { name: "Mensagens", exact: true }));
  fireEvent.click(await screen.findByRole("button", { name: /Alice/ }));
  fireEvent.change(screen.getByRole("textbox", { name: "Escreva uma mensagem" }), { target: { value: "Enviar uma vez" } });
  fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
  fireEvent.click(screen.getByRole("button", { name: "Feed", exact: true }));
  fireEvent.click(screen.getByRole("button", { name: "Mensagens", exact: true }));
  fireEvent.click(await screen.findByRole("button", { name: /Alice.*Rascunho/ }));
  expect(screen.getByRole("button", { name: "Enviando…" }).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Enviando…" }));
  expect(sent).toBe(1);
  await act(async () => pending.resolve({ id: "enviada-uma-vez" }));
  await waitFor(() => expect(screen.getByRole("textbox", { name: "Escreva uma mensagem" }).value).toBe(""));
});

it("filters existing conversations locally by accent-insensitive name or @handle", async () => {
  const jose = { id: "jose", name: "José  Álvares", username: "jota_42", lastText: "Chave secreta" };
  const other = { id: "segundo", name: "Jota 42", username: "segundo", lastText: "Olá" };
  api.mockImplementation(async (route) => route === "/conversations" ? [jose, other, bruno] : []);
  render(<Messages user={currentUser} onFlash={() => {}} />);
  const sidebar = screen.getByRole("region", { name: "Conversas" });
  const search = await within(sidebar).findByRole("searchbox", { name: "Buscar conversas" });
  const input = (value) => fireEvent.change(search, { target: { value } });
  const results = () => within(sidebar).getAllByRole("button").filter((b) => b.hasAttribute("aria-pressed"));
  expect(results()).toHaveLength(3);
  input("  JOSE alv  ");
  expect(results()).toHaveLength(1);
  expect(results()[0].textContent).toContain("José");
  input("@JOTA_42");
  expect(results()).toHaveLength(1);
  fireEvent.click(results()[0]);
  expect(await screen.findByRole("textbox", { name: "Escreva uma mensagem" })).toBeTruthy();
  fireEvent.change(screen.getByRole("textbox", { name: "Escreva uma mensagem" }), { target: { value: "Ainda não enviado" } });
  input("chave secreta");
  expect(within(sidebar).getByRole("status").textContent).toBe("Nenhuma conversa encontrada.");
  expect(screen.getByRole("textbox", { name: "Escreva uma mensagem" }).value).toBe("Ainda não enviado");
  fireEvent.click(within(sidebar).getByRole("button", { name: "Limpar busca de conversas" }));
  expect(search.value).toBe("");
  expect(document.activeElement).toBe(search);
  expect(results()).toHaveLength(3);
  input("bruno");
  fireEvent.keyDown(search, { key: "Escape" });
  expect(results()).toHaveLength(3);
  expect(api.mock.calls.filter(([route]) => route.startsWith("/search"))).toHaveLength(0);
});

it("blocks chat and feed sends while offline without clearing or automatically sending drafts", async () => {
  localStorage.setItem("datatree_token", "session");
  let online = true;
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => online });
  const calls = [];
  api.mockImplementation(async (route, options) => {
    if (route === "/me") return currentUser;
    if (route === "/conversations") return [alice];
    if (options.method === "POST") calls.push(route);
    return [];
  });
  function network(value) {
    online = value;
    fireEvent(window, new window.Event(value ? "online" : "offline"));
  }
  try {
    render(<Root />);
    const post = await screen.findByPlaceholderText("Compartilhe algo com sua rede…");
    network(false);
    expect(await screen.findByText(/Sem conexão/)).toBeTruthy();
    fireEvent.change(post, { target: { value: "Publicação em edição" } });
    expect(screen.getByRole("button", { name: "Publicar", exact: true }).disabled).toBe(true);
    expect(screen.getByRole("button", { name: "Salvar rascunho" }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Mensagens", exact: true }));
    expect(screen.getByText("Reconecte-se para carregar suas conversas.")).toBeTruthy();
    network(true);
    fireEvent.click(await screen.findByRole("button", { name: /Alice/ }));
    const chat = screen.getByRole("textbox", { name: "Escreva uma mensagem" });
    network(false);
    fireEvent.change(chat, { target: { value: "Mensagem em edição" } });
    expect(screen.getByRole("button", { name: "Enviar" }).disabled).toBe(true);
    fireEvent.keyDown(chat, { key: "Enter" });
    expect(calls).toEqual([]);
    network(true);
    expect(screen.queryByText(/Sem conexão/)).toBeNull();
    expect(chat.value).toBe("Mensagem em edição");
    expect(screen.getByRole("button", { name: "Enviar" }).disabled).toBe(false);
    expect(calls).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));
    await waitFor(() => expect(chat.value).toBe(""));
    expect(calls).toEqual(["/messages"]);
    fireEvent.click(screen.getByRole("button", { name: "Feed", exact: true }));
    expect(screen.getByPlaceholderText("Compartilhe algo com sua rede…").value).toBe("Publicação em edição");
    expect(screen.getByRole("button", { name: "Publicar", exact: true }).disabled).toBe(false);
  } finally {
    delete navigator.onLine;
  }
});

it("reuses the same send key after a failed response but starts a new one after editing", async () => {
  localStorage.setItem("datatree_token", "session");
  const sent = [];
  api.mockImplementation(async (route, options) => {
    if (route === "/me") return currentUser;
    if (route === "/conversations") return [alice];
    if (route === "/messages" && options.method === "POST") {
      sent.push([options.headers.get("X-Message-Key"), JSON.parse(options.body).text]);
      if (sent.length < 3) throw new TypeError("A conexão caiu");
      return { id: "sent" };
    }
    return [];
  });
  render(<Root />);
  await screen.findByRole("heading", { name: "Seu feed" });
  const open = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Mensagens", exact: true }));
    fireEvent.click(await screen.findByRole("button", { name: /Alice/ }));
    return screen.getByRole("textbox", { name: "Escreva uma mensagem" });
  };
  let input = await open();
  const send = () => fireEvent.click(screen.getByRole("button", { name: "Enviar", exact: true }));
  fireEvent.change(input, { target: { value: "Mensagem original" } });
  send();
  expect(await screen.findByText(/Não deu para confirmar o envio/)).toBeTruthy();
  await waitFor(() => expect(screen.getByRole("button", { name: "Enviar", exact: true }).disabled).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "Feed", exact: true }));
  input = await open();
  expect(input.value).toBe("Mensagem original");
  send();
  await waitFor(() => expect(screen.getByRole("button", { name: "Enviar", exact: true }).disabled).toBe(false));
  expect(sent[0][0]).toMatch(/^[a-f0-9]{32}$/);
  expect(sent[1]).toEqual(sent[0]);
  fireEvent.change(input, { target: { value: "Mensagem editada" } });
  send();
  await waitFor(() => expect(input.value).toBe(""));
  expect(sent[2][0]).not.toBe(sent[0][0]);
  expect(sent[2][1]).toBe("Mensagem editada");
});

it("combines the unread conversations filter with name search and keeps the open chat", async () => {
  const contacts = [{ ...alice, unreadCount: 2 }, { ...bruno, unreadCount: 0 }];
  api.mockImplementation(async (route) => route === "/conversations" ? contacts : []);
  render(<Messages user={currentUser} onFlash={() => {}} />);
  const sidebar = screen.getByRole("region", { name: "Conversas" });
  const row = await within(sidebar).findByRole("button", { name: /Alice.*2 mensagens não lidas/ });
  const filter = within(sidebar).getByRole("checkbox", { name: "Só não lidas" });
  expect(within(sidebar).getByRole("button", { name: /Bruno/ })).toBeTruthy();
  fireEvent.click(filter);
  expect(within(sidebar).queryByRole("button", { name: /Bruno/ })).toBeNull();
  fireEvent.click(row);
  const composer = await screen.findByRole("textbox", { name: "Escreva uma mensagem" });
  fireEvent.change(composer, { target: { value: "rascunho" } });
  const search = within(sidebar).getByRole("searchbox");
  fireEvent.change(search, { target: { value: "bruno" } });
  expect(within(sidebar).getByRole("status").textContent.trim()).toBe("Nenhuma conversa não lida encontrada.");
  expect(composer.value).toBe("rascunho");
  fireEvent.click(filter);
  expect(within(sidebar).getByRole("button", { name: /Bruno/ })).toBeTruthy();
});

it("shows the unread conversation count on the main Messages button without changing its accessible name", async () => {
  localStorage.setItem("datatree_token", "session");
  api.mockImplementation(async (route) => route === "/me" ? currentUser
    : route === "/conversations/unread" ? { count: 105 } : []);
  render(<Root />);
  const nav = await screen.findByRole("navigation", { name: "Navegação principal" });
  const button = within(nav).getByRole("button", { name: "Mensagens", exact: true });
  expect(await within(button).findByText("99+")).toBeTruthy();
  expect(document.getElementById(button.getAttribute("aria-describedby")).textContent.trim()).toBe("105 conversas não lidas");
  expect(screen.getByRole("heading", { name: "Seu feed" })).toBeTruthy();
  expect(api.mock.calls.some(([route]) => route === "/conversations")).toBe(false);
});

it("reports a reply without marking it removed or reporting its parent", async () => {
  const post = { id: "discuss", author: alice, content: "Post aberto", likes: 0, comments: 2 };
  const onFlash = vi.fn();
  api.mockImplementation(async (route, options) => {
    if (route === "/posts/discuss/comments") return [
      { id: "mine", user: currentUser, text: "Meu comentário" },
      { id: "reply", user: bruno, text: "Resposta de Bruno", parentId: "mine" },
    ];
    if (route.endsWith("/report") && options.method === "POST") return { received: true };
    return [];
  });
  render(<Post post={post} currentUserId={currentUser.id} onFlash={onFlash} />);
  fireEvent.click(screen.getByRole("button", { name: "Comentários (2)" }));
  fireEvent.click(await screen.findByRole("button", { name: "Denunciar comentário" }));
  const modal = screen.getByRole("dialog", { name: "Denunciar comentário" });
  fireEvent.change(within(modal).getByRole("combobox", { name: "Motivo" }), { target: { value: "spam" } });
  fireEvent.click(within(modal).getByRole("button", { name: "Enviar denúncia" }));
  expect((await screen.findByRole("button", { name: "Denúncia enviada" })).disabled).toBe(true);
  expect(api.mock.calls.filter(([route]) => route.endsWith("/report")).map(([route]) => route))
    .toEqual(["/posts/discuss/comments/reply/report"]);
  expect(screen.getByText("Meu comentário")).toBeTruthy();
  expect(screen.getByText("Resposta de Bruno")).toBeTruthy();
});

it("lets a moderator close a reported comment without sending a post moderation action", async () => {
  const onFlash = vi.fn();
  let closed = false;
  api.mockImplementation(async (route) => {
    if (route === "/moderation/reports" && !closed) return [{
      id: "reported-comment", kind: "comment", author: "bruno", excerpt: "Texto para revisar",
      count: 1, canReview: true, reports: [{ category: "spam", details: "" }],
    }];
    if (route === "/moderation/comment-reports/reported-comment/close") closed = true;
    return [];
  });
  render(<Moderation user={{ ...currentUser, title: "staff" }} onFlash={onFlash} />);
  const item = (await screen.findByText("Texto para revisar")).closest("article");
  expect(within(item).getByRole("button", { name: "Remover comentário" })).toBeTruthy();
  fireEvent.change(within(item).getByRole("textbox", { name: "Motivo da revisão" }), {
    target: { value: "Revisado sem remoção" },
  });
  fireEvent.click(within(item).getByRole("button", { name: "Encerrar sem remover" }));
  await screen.findByText("Nenhuma denúncia aguardando revisão.");
  expect(closed).toBe(true);
  expect(onFlash).toHaveBeenCalledWith("Denúncias encerradas. O comentário continua visível.");
});

it("copies only the message body and provides manual selection when the clipboard is unavailable", async () => {
  const body = "Linha 1\nLinha 2 🌳";
  const note = { ...message("copy", body), replyTo: { senderId: "me", excerpt: "Texto da citação" } };
  const fileOnly = { ...message("only-file", ""), attachment: { name: "privado.txt", size: 100 } };
  const writeText = vi.fn().mockImplementation(async () => {});
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  const onFlash = vi.fn();
  api.mockImplementation(async (route) => route === "/conversations" ? [alice]
    : route === "/messages/alice" ? [note, fileOnly] : []);
  try {
    render(<Messages user={currentUser} onFlash={onFlash} />);
    fireEvent.click(await screen.findByRole("button", { name: /Alice/ }));
    const copy = await screen.findByRole("button", { name: "Copiar texto da mensagem de Alice" });
    expect(screen.getAllByRole("button", { name: /Copiar texto da mensagem/ })).toHaveLength(1);
    fireEvent.click(copy);
    await waitFor(() => expect(onFlash).toHaveBeenCalledWith("Texto da mensagem copiado."));
    expect(writeText).toHaveBeenCalledWith(body);
    writeText.mockImplementation(async () => { throw new Error("Não permitido"); });
    fireEvent.click(copy);
    const dialog = await screen.findByRole("dialog", { name: "Copiar texto da mensagem" });
    const field = within(dialog).getByRole("textbox", { name: "Texto da mensagem" });
    expect(field.readOnly).toBe(true);
    expect(field.value).toBe(body);
    fireEvent.click(within(dialog).getByRole("button", { name: "Selecionar texto" }));
    expect(document.activeElement).toBe(field);
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe(body.length);
    fireEvent.keyDown(field, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.mock.calls.some(([, options]) => options?.method === "POST")).toBe(false);
  } finally {
    delete navigator.clipboard;
  }
});

it("jumps to recent messages without changing the current composer", async () => {
  api.mockImplementation(async (route) => route === "/conversations" ? [alice]
    : route === "/messages/alice" ? [message("latest-jump", "Último recado")] : []);
  render(<Messages user={currentUser} onFlash={() => {}} />);
  fireEvent.click(await screen.findByRole("button", { name: /Alice/ }));
  await screen.findByText("Último recado", { exact: true, selector: ".chat-message-text" });
  const history = screen.getByRole("region", { name: "Histórico da conversa" });
  Object.defineProperties(history, { scrollHeight: { value: 1000 }, clientHeight: { value: 300 } });
  const composer = screen.getByRole("textbox", { name: "Escreva uma mensagem" });
  fireEvent.change(composer, { target: { value: "Rascunho que fica" } });
  history.scrollTop = 250;
  fireEvent.scroll(history);
  const jump = screen.getByRole("button", { name: /Ir para as mais recentes/ });
  fireEvent.click(jump);
  expect(history.scrollTop).toBeGreaterThanOrEqual(700);
  expect(document.activeElement).toBe(history);
  expect(screen.queryByRole("button", { name: /Ir para as mais recentes/ })).toBeNull();
  expect(composer.value).toBe("Rascunho que fica");
});

it("combines file access with a folder and sorts without changing the files", async () => {
  const fixtures = [
    { id: "ten", name: "Álbum 10.txt", size: 120, visibility: "public", folder: "Música" },
    { id: "private", name: "Álbum privado.txt", size: 260, visibility: "private", folder: "Música" },
    { id: "two", name: "Álbum 2.txt", size: 90, visibility: "public", folder: "Música" },
    { id: "other", name: "Outro público.txt", size: 190, visibility: "public", folder: "Outra" },
  ];
  api.mockImplementation(async (route) => route === "/files" ? fixtures : []);
  const { container } = render(<Files onFlash={vi.fn()} />);
  await screen.findByTitle("Álbum 10.txt");
  const names = () => [...container.querySelectorAll(".file-info b")].map((el) => el.textContent);
  fireEvent.change(screen.getByRole("combobox", { name: "Acesso" }), { target: { value: "public" } });
  fireEvent.change(screen.getByRole("combobox", { name: "Pasta" }), { target: { value: "folder:Música" } });
  expect(names()).toEqual(["Álbum 10.txt", "Álbum 2.txt"]);
  const order = screen.getByRole("combobox", { name: "Ordenar por" });
  fireEvent.change(order, { target: { value: "name" } });
  expect(names()).toEqual(["Álbum 2.txt", "Álbum 10.txt"]);
  fireEvent.change(order, { target: { value: "size" } });
  expect(names()).toEqual(["Álbum 10.txt", "Álbum 2.txt"]);
  fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
  expect(names()).toEqual(fixtures.map((file) => file.name));
  expect(order.value).toBe("recent");
  expect(api.mock.calls).toHaveLength(1);
});

it("pauses an upload after the file in progress and resumes only the remaining files", async () => {
  const first = deferred();
  const names = [];
  api.mockImplementation(async (route, options) => {
    if (route !== "/files/upload") return [];
    const name = options.body.get("file").name;
    names.push(name);
    return name === "primeiro.txt" ? first.promise : { id: name };
  });
  render(<Files onFlash={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: /Enviar arquivos/ }));
  const dialog = screen.getByRole("dialog", { name: "Enviar arquivos" });
  const files = ["primeiro.txt", "segundo.txt", "terceiro.txt"].map((name) => new File(["abc"], name));
  fireEvent.change(within(dialog).getByLabelText("Selecionar arquivos"), { target: { files } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Enviar arquivos" }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Pausar após este arquivo" }));
  expect(names).toEqual(["primeiro.txt"]);
  expect(within(dialog).getByRole("status").textContent).toContain("O lote vai pausar");
  await act(async () => first.resolve({ id: "primeiro" }));
  const resume = await within(dialog).findByRole("button", { name: "Continuar envio" });
  expect(within(dialog).queryByText("primeiro.txt")).toBeNull();
  expect(within(dialog).getByText("segundo.txt")).toBeTruthy();
  expect(names).toEqual(["primeiro.txt"]);
  fireEvent.click(resume);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(names).toEqual(["primeiro.txt", "segundo.txt", "terceiro.txt"]);
});

it("opens a private image from Files on demand, retries a failed preview, and restores focus", async () => {
  const file = { id: "private-photo", name: "Foto privada.png", visibility: "private",
    type: "image/png", size: 20, previewUrl: "/api/files/private-photo/preview", downloadUrl: "/api/files/private-photo/download" };
  api.mockImplementation(async (route) => route === "/files" ? [file, { ...file, id: "doc",
    name: "Documento.pdf", type: "application/pdf" }] : []);
  request.mockImplementationOnce(async () => new Response(JSON.stringify({ error: "Prévia indisponível" }), {
    status: 503, headers: { "Content-Type": "application/json" },
  })).mockImplementationOnce(async () => new Response(new Blob(["image"], { type: "image/png" })));
  render(<Files onFlash={vi.fn()} />);
  const launch = await screen.findByRole("button", { name: "Visualizar Foto privada.png" });
  expect(screen.queryByRole("button", { name: "Visualizar Documento.pdf" })).toBeNull();
  expect(request.mock.calls).toHaveLength(0);
  launch.focus();
  fireEvent.click(launch);
  const dialog = screen.getByRole("dialog", { name: "Prévia da imagem" });
  expect((await within(dialog).findByRole("alert")).textContent).toContain("Prévia indisponível");
  fireEvent.click(within(dialog).getByRole("button", { name: "Tentar novamente" }));
  expect(await within(dialog).findByRole("img", { name: file.name })).toBeTruthy();
  fireEvent.click(within(dialog).getByRole("button", { name: "Tamanho original" }));
  expect(within(dialog).getByRole("button", { name: "Tamanho original" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(launch);
  expect(request.mock.calls.map(([url]) => url)).toEqual([file.previewUrl, file.previewUrl]);
});

it("keeps pending files and their retry key when an upload loses its connection", async () => {
  localStorage.setItem("datatree_token", "session");
  const names = [];
  let network = true;
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => network });
  api.mockImplementation(async (route, options) => {
    if (route === "/me") return currentUser;
    if (route !== "/files/upload") return [];
    const name = options.body.get("file").name;
    names.push({ name, key: options.headers.get("X-Upload-Key") });
    if (names.length === 2) {
      network = false;
      window.dispatchEvent(new window.Event("offline"));
      throw new TypeError("Failed to fetch");
    }
    return { id: name };
  });
  try {
    render(<Root />);
    fireEvent.click(await screen.findByRole("button", { name: "Arquivos", exact: true }));
    fireEvent.click(screen.getByRole("button", { name: /Enviar arquivos/ }));
    const dialog = screen.getByRole("dialog", { name: "Enviar arquivos" });
    const files = ["ok.txt", "incerto.txt", "pendente.txt"].map((name) => new File(["abc"], name));
    fireEvent.change(within(dialog).getByLabelText("Selecionar arquivos"), { target: { files } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Enviar arquivos" }));
    const resume = await within(dialog).findByRole("button", { name: "Continuar envio" });
    expect(resume.disabled).toBe(true);
    expect(within(dialog).getByRole("status").textContent).toContain("Sem conexão.");
    expect(names.map((file) => file.name)).toEqual(["ok.txt", "incerto.txt"]);
    expect(within(dialog).queryByText("ok.txt")).toBeNull();
    expect(within(dialog).getByText("pendente.txt")).toBeTruthy();
    network = true;
    fireEvent(window, new window.Event("online"));
    expect(resume.disabled).toBe(false);
    expect(names).toHaveLength(2);
    fireEvent.click(resume);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(names.map((file) => file.name)).toEqual(["ok.txt", "incerto.txt", "incerto.txt", "pendente.txt"]);
    expect(names[1].key).toBe(names[2].key);
  } finally {
    delete navigator.onLine;
  }
});

it("collapses long comment threads and preserves an open edit when toggling replies", async () => {
  const post = { id: "long-thread", author: alice, content: "Tópico longo", likes: 0, comments: 6 };
  const roots = [{ id: "root", user: alice, text: "Pergunta" }, { id: "other", user: alice, text: "Outro comentário" }];
  const replies = Array.from({ length: 4 }, (_, i) => ({
    id: `reply-${i}`, parentId: "root", text: `Resposta ${i}`, user: i === 0 ? currentUser : bruno,
  }));
  api.mockImplementation(async (route) => route === "/posts/long-thread/comments" ? [...roots, ...replies] : []);
  render(<Post post={post} currentUserId={currentUser.id} onFlash={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "Comentários (6)" }));
  const toggle = await screen.findByRole("button", { name: "Ver 4 respostas" });
  const region = document.getElementById(toggle.getAttribute("aria-controls"));
  expect(region.hidden).toBe(true);
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(screen.getByText("Outro comentário")).toBeTruthy();
  fireEvent.click(toggle);
  expect(region.hidden).toBe(false);
  fireEvent.click(within(region).getByRole("button", { name: "Editar meu comentário" }));
  fireEvent.change(within(region).getByRole("textbox", { name: "Editar comentário" }), {
    target: { value: "Edição ainda não salva" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Ocultar 4 respostas" }));
  expect(region.hidden).toBe(true);
  fireEvent.click(within(region.closest(".comment-thread")).getByRole("button", { name: "Responder ao comentário de Alice" }));
  expect(region.hidden).toBe(false);
  expect(within(region).getByRole("textbox", { name: "Editar comentário" }).value).toBe("Edição ainda não salva");
  expect(screen.getByRole("group", { name: "Resposta a comentário" })).toBeTruthy();
  expect(api.mock.calls.some(([, options]) => ["POST", "PATCH"].includes(options?.method))).toBe(false);
});

it("opens and focuses the exact notified reply inside a long thread", async () => {
  localStorage.setItem("datatree_token", "session");
  const notice = { id: "new-comment", type: "comment", message: "respondeu ao seu comentário.", actor: alice,
    createdAt: "2026-12-11T12:00:00Z",
    target: { kind: "post", id: "post-with-thread", comments: true, commentId: "reply-3" } };
  const rows = [{ id: "root", user: currentUser, text: "Pergunta" }, ...Array.from({ length: 4 },
    (_, i) => ({ id: `reply-${i}`, parentId: "root", user: alice, text: `Resposta ${i}` }))];
  api.mockImplementation(async (route) => {
    if (route === "/me") return currentUser;
    if (route === "/notifications") return [notice];
    if (route === "/posts/post-with-thread") return { id: "post-with-thread", author: alice, content: "Tópico", likes: 0, comments: 5 };
    if (route === "/posts/post-with-thread/comments") return rows;
    return [];
  });
  render(<Root />);
  fireEvent.click(await screen.findByRole("button", { name: "Notificações" }));
  fireEvent.click(await screen.findByRole("button", { name: "Ver comentário" }));
  const target = await screen.findByRole("group", { name: "Comentário da notificação" });
  expect(target.textContent).toContain("Resposta 3");
  expect(document.activeElement).toBe(target);
  expect(screen.getByRole("button", { name: "Ocultar 4 respostas" }).getAttribute("aria-expanded")).toBe("true");
  expect(screen.queryByText(/não está mais disponível/)).toBeNull();
});

it("restores the existing session automatically after starting offline, without remounting on later reconnects", async () => {
  let online = false;
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => online });
  localStorage.setItem("datatree_token", "previous-session");
  let checks = 0;
  api.mockImplementation(async (route) => {
    if (route === "/me") { checks++; return currentUser; }
    return [];
  });
  function reconnect(value) {
    online = value;
    fireEvent(window, new window.Event(value ? "online" : "offline"));
  }
  try {
    render(<Root />);
    expect((await screen.findByRole("alert")).textContent).toContain("Sem conexão");
    expect(screen.getByRole("button", { name: "Tentar novamente" }).disabled).toBe(true);
    expect(checks).toBe(0);
    reconnect(true);
    await screen.findByRole("heading", { name: "Seu feed" });
    const draft = screen.getByPlaceholderText("Compartilhe algo com sua rede…");
    fireEvent.change(draft, { target: { value: "Rascunho que precisa ficar" } });
    reconnect(false);
    reconnect(true);
    expect(draft.value).toBe("Rascunho que precisa ficar");
    expect(screen.getByPlaceholderText("Compartilhe algo com sua rede…")).toBe(draft);
    expect(checks).toBe(1);
    expect(localStorage.getItem("datatree_token")).toBe("previous-session");
  } finally {
    delete navigator.onLine;
  }
});

it("opens the browser's installation dialog only after an explicit click in Settings", async () => {
  localStorage.setItem("datatree_token", "session");
  api.mockImplementation(async (route) => route === "/me" ? currentUser : []);
  render(<Root />);
  await screen.findByRole("heading", { name: "Seu feed" });
  const first = new window.Event("beforeinstallprompt", { cancelable: true });
  const prompt = vi.fn().mockImplementation(async () => ({ outcome: "dismissed" }));
  Object.defineProperty(first, "prompt", { value: prompt });
  fireEvent(window, first);
  expect(first.defaultPrevented).toBe(true);
  expect(prompt).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Configurações", exact: true }));
  const card = screen.getByRole("region", { name: "Aplicativo" });
  fireEvent.click(within(card).getByRole("button", { name: "Instalar DataTree" }));
  expect(await within(card).findByText(/Instalação dispensada/)).toBeTruthy();
  expect(prompt).toHaveBeenCalledTimes(1);
  expect(within(card).queryByRole("button", { name: "Instalar DataTree" })).toBeNull();
  const second = new window.Event("beforeinstallprompt", { cancelable: true });
  Object.defineProperty(second, "prompt", { value: vi.fn().mockImplementation(async () => ({ outcome: "accepted" })) });
  fireEvent(window, second);
  fireEvent.click(within(card).getByRole("button", { name: "Instalar DataTree" }));
  expect(await within(card).findByText(/Confirmação recebida/)).toBeTruthy();
  fireEvent(window, new window.Event("appinstalled"));
  expect(within(card).getByText(/já está instalado/)).toBeTruthy();
});

it("groups messages by the local date without repeating the separator when an older page is loaded", async () => {
  const item = (id, date, time) => ({ ...message(id, id), created_at: new Date(2026, 11, date, time).toISOString() });
  const recent = [item("um", 10, 23), item("dois", 11, 0), item("três", 11, 1)];
  const older = [item("mais antigo", 9, 23), item("mesmo dia", 10, 10)];
  vi.stubGlobal("fetch", async (url) => {
    const respond = (rows, headers) => new Response(JSON.stringify(rows), { headers });
    if (url === "/api/messages/alice") return respond(recent, { "X-Next-Cursor": "um", "X-Latest-Cursor": "três" });
    if (url === "/api/messages/alice?before=um") return respond(older);
    return respond([]);
  });
  render(<Messages user={currentUser} initialContact={alice} onFlash={() => {}} />);
  const history = await screen.findByRole("region", { name: "Histórico da conversa" });
  await within(history).findByRole("separator", { name: "11 de dezembro de 2026" });
  expect(within(history).getAllByRole("separator")).toHaveLength(2);
  fireEvent.click(within(history).getByRole("button", { name: "Carregar mensagens anteriores" }));
  await within(history).findByRole("separator", { name: "9 de dezembro de 2026" });
  expect(within(history).getAllByRole("separator").map((node) => node.textContent)).toEqual([
    "9 de dezembro de 2026", "10 de dezembro de 2026", "11 de dezembro de 2026",
  ]);
  expect(history.querySelectorAll(".bubble")).toHaveLength(5);
});

it("filters the notification list by type and unread state without marking hidden notices", async () => {
  localStorage.setItem("datatree_token", "session");
  const items = [
    { id: "recent-comment", type: "comment", message: "Comentário novo da central", read: false,
      target: { kind: "post", id: "my-notified-post", comments: true } },
    { id: "old-comment", type: "comment", message: "Comentário já lido", read: true },
    { id: "new-like", type: "like", message: "Curtida pendente", read: false },
  ].map((notice) => ({ ...notice, actor: alice, createdAt: "2026-12-11T12:00:00Z" }));
  const marked = new Set();
  api.mockImplementation(async (route) => {
    if (route === "/me") return currentUser;
    if (route === "/notifications") return items.map((notice) => ({ ...notice, read: notice.read || marked.has(notice.id) }));
    const mark = route.match(/^\/notifications\/(.+)\/read$/);
    if (mark) { marked.add(mark[1]); return { read: true }; }
    if (route === "/posts/my-notified-post") return { id: "my-notified-post", author: currentUser, content: "Destino do comentário", likes: 0, comments: 0 };
    return [];
  });
  render(<Root />);
  fireEvent.click(await screen.findByRole("button", { name: "Notificações" }));
  await screen.findByText(/Curtida pendente/);
  const filters = screen.getByRole("group", { name: "Filtrar notificações" });
  fireEvent.change(within(filters).getByRole("combobox", { name: "Tipo de aviso" }), { target: { value: "comment" } });
  expect(screen.queryByText(/Curtida pendente/)).toBeNull();
  fireEvent.click(within(filters).getByRole("checkbox", { name: "Só não lidas" }));
  expect(screen.queryByText(/Comentário já lido/)).toBeNull();
  expect(marked.size).toBe(0);
  fireEvent.click(screen.getByRole("button", { name: "Ver comentários" }));
  await screen.findByText("Destino do comentário");
  fireEvent.click(screen.getByRole("button", { name: "Voltar às notificações" }));
  expect(screen.getByRole("combobox", { name: "Tipo de aviso" }).value).toBe("comment");
  expect(screen.getByRole("checkbox", { name: "Só não lidas" }).checked).toBe(true);
  expect(screen.getByText("Nenhuma notificação com esses filtros.")).toBeTruthy();
  expect([...marked]).toEqual(["recent-comment"]);
});

it("opens a comment permalink and copies the destination without sharing comment text", async () => {
  window.history.replaceState(null, "", "/?post=post-do-link&comment=resposta-alvo");
  localStorage.setItem("datatree_token", "session");
  const writeText = vi.fn().mockImplementation(async () => {});
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  const post = { id: "post-do-link", author: alice, content: "Post vinculado", comments: 2, likes: 0 };
  api.mockImplementation(async (route) => {
    if (route === "/me") return currentUser;
    if (route === "/posts/post-do-link") return post;
    if (route === "/posts/post-do-link/comments") return [
      { id: "original", user: alice, text: "Comentário raiz" },
      { id: "resposta-alvo", parentId: "original", user: bruno, text: "Conteúdo não incluído no link" },
    ];
    return [];
  });
  try {
    render(<Root />);
    const target = await screen.findByRole("group", { name: "Comentário do link" });
    expect(target.textContent).toContain("Conteúdo não incluído no link");
    fireEvent.click(within(target).getByRole("button", { name: "Compartilhar comentário" }));
    const dialog = screen.getByRole("dialog", { name: "Compartilhar comentário" });
    const field = within(dialog).getByRole("textbox", { name: "Link do comentário" });
    const expected = window.location.origin + "/?post=post-do-link&comment=resposta-alvo";
    expect(field.value).toBe(expected);
    fireEvent.click(within(dialog).getByRole("button", { name: "Copiar link" }));
    await within(dialog).findByText("Link do comentário copiado.");
    expect(writeText).toHaveBeenCalledWith(expected);
    expect(api.mock.calls.some(([, options]) => options?.method === "POST")).toBe(false);
    fireEvent.keyDown(dialog, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Feed", exact: true }));
    expect(window.location.search).toBe("");
  } finally {
    delete navigator.clipboard;
  }
});

it("previews a video in Arquivos only on demand, without autoplay or looping", async () => {
  const file = { id: "private-movie", name: "Vídeo privado.webm", size: 20,
    visibility: "private", type: "video/webm", previewUrl: "/api/files/private-movie/preview" };
  api.mockImplementation(async (route) => route === "/files" ? [file] : []);
  request.mockImplementationOnce(async () => new Response(JSON.stringify({ error: "Falha temporária no vídeo" }), {
    status: 503, headers: { "Content-Type": "application/json" },
  })).mockImplementationOnce(async () => new Response(new Blob(["video"], { type: "video/webm" })));
  render(<Files onFlash={vi.fn()} />);
  const launch = await screen.findByRole("button", { name: "Visualizar Vídeo privado.webm" });
  expect(request.mock.calls).toHaveLength(0);
  launch.focus();
  fireEvent.click(launch);
  const dialog = screen.getByRole("dialog", { name: "Prévia do vídeo" });
  expect((await within(dialog).findByRole("alert")).textContent).toContain("Falha temporária no vídeo");
  fireEvent.click(within(dialog).getByRole("button", { name: "Tentar novamente" }));
  await waitFor(() => expect(dialog.querySelector("video")).toBeTruthy());
  const video = dialog.querySelector("video");
  expect(video.controls).toBe(true);
  expect(video.autoplay).toBe(false);
  expect(video.loop).toBe(false);
  expect(video.muted).toBe(false);
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(launch);
  expect(request.mock.calls.map(([url]) => url)).toEqual([file.previewUrl, file.previewUrl]);
});

it("renders text file previews literally and shows whether more content is available", async () => {
  const file = { id: "private-note", name: "Notas.txt", size: 70000,
    visibility: "private", type: "text/plain", previewUrl: "/api/files/private-note/preview" };
  const body = "<b>marcação literal</b>\nSegunda linha";
  api.mockImplementation(async (route) => route === "/files" ? [file] : []);
  request.mockImplementation(async () => new Response(JSON.stringify({ text: body, truncated: true }), {
    headers: { "Content-Type": "application/json" },
  }));
  render(<Files onFlash={vi.fn()} />);
  const launch = await screen.findByRole("button", { name: "Visualizar Notas.txt" });
  expect(request.mock.calls).toHaveLength(0);
  fireEvent.click(launch);
  const modal = await screen.findByRole("dialog", { name: "Prévia de texto" });
  const content = await within(modal).findByLabelText("Conteúdo do arquivo");
  expect(content.textContent).toBe(body);
  expect(content.querySelector("b")).toBeNull();
  expect(within(modal).getByRole("status").textContent).toContain("só o início");
  expect(request.mock.calls.map(([url]) => url)).toEqual([file.previewUrl]);
});

it("moves only selected library files into a new folder after explicit confirmation", async () => {
  let files = [
    { id: "one", name: "Primeiro.txt", size: 10, visibility: "private", folder: "" },
    { id: "two", name: "Segundo.txt", size: 10, visibility: "public", folder: "" },
    { id: "three", name: "Terceiro.txt", size: 11, visibility: "followers", folder: "" },
  ];
  const onFlash = vi.fn();
  api.mockImplementation(async (route, options) => {
    if (route === "/files") return files;
    if (route === "/files/batch/folder") {
      expect(options.method).toBe("PATCH");
      const { ids, folder } = JSON.parse(options.body);
      files = files.map((file) => ids.includes(file.id) ? { ...file, folder } : file);
      return { moved: ids.length, folder };
    }
    return [];
  });
  render(<Files onFlash={onFlash} />);
  fireEvent.click(await screen.findByRole("button", { name: "Selecionar arquivos", exact: true }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Selecionar Primeiro.txt" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Selecionar Segundo.txt" }));
  fireEvent.click(screen.getByRole("button", { name: "Mover selecionados" }));
  const modal = screen.getByRole("dialog", { name: "Mover arquivos" });
  expect(within(modal).getByRole("button", { name: "Confirmar mudança de pasta" }).disabled).toBe(true);
  const list = within(modal).getByRole("list", { name: "Arquivos selecionados" });
  expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Primeiro.txt", "Segundo.txt"]);
  fireEvent.change(within(modal).getByRole("combobox", { name: "Destino" }), { target: { value: "new:" } });
  fireEvent.change(within(modal).getByRole("textbox", { name: "Nome da nova pasta" }), { target: { value: "Trabalhos" } });
  expect(api.mock.calls.some(([route]) => route === "/files/batch/folder")).toBe(false);
  fireEvent.click(within(modal).getByRole("button", { name: "Confirmar mudança de pasta" }));
  await waitFor(() => expect(onFlash).toHaveBeenCalledWith("2 arquivos movidos."));
  expect(files.map((file) => [file.folder, file.visibility])).toEqual([
    ["Trabalhos", "private"], ["Trabalhos", "public"], ["", "followers"],
  ]);
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("renames the whole folder including files hidden by filters and keeps the new folder selected", async () => {
  let files = [
    { id: "visible", name: "Visível.txt", folder: "Aulas", visibility: "public", size: 20 },
    { id: "hidden", name: "Privado.txt", folder: "Aulas", visibility: "private", size: 20 },
  ];
  const calls = [];
  api.mockImplementation(async (route, options) => {
    if (route === "/files") return files;
    if (route === "/files/folders/rename") {
      const request = JSON.parse(options.body);
      calls.push(request);
      files = files.map((file) => ({ ...file, folder: request.to }));
      return { folder: request.to, renamed: 2 };
    }
    return [];
  });
  render(<Files onFlash={vi.fn()} />);
  await screen.findByTitle("Visível.txt");
  const folder = screen.getByRole("combobox", { name: "Pasta", exact: true });
  fireEvent.change(folder, { target: { value: "folder:Aulas" } });
  fireEvent.change(screen.getByRole("combobox", { name: "Acesso" }), { target: { value: "public" } });
  expect(screen.queryByTitle("Privado.txt")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Renomear pasta" }));
  const dialog = screen.getByRole("dialog", { name: "Renomear pasta" });
  expect(within(dialog).getByText(/tem 2 arquivos/)).toBeTruthy();
  expect(within(dialog).getByRole("button", { name: "Salvar novo nome" }).disabled).toBe(true);
  fireEvent.change(within(dialog).getByRole("textbox", { name: "Novo nome da pasta" }), { target: { value: "Materiais" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Salvar novo nome" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(calls).toEqual([{ from: "Aulas", to: "Materiais" }]);
  expect(folder.value).toBe("folder:Materiais");
  expect(screen.queryByTitle("Privado.txt")).toBeNull();
});

it("loads older notifications without dropping the filter or duplicate items on refresh", async () => {
  localStorage.setItem("datatree_token", "session");
  const item = (id, type, message) => ({ id, type, message, read: false, createdAt: "2026-12-11T12:00:00Z" });
  const recent = item("recent", "like", "Aviso recente"), older = item("old", "comment", "Comentário mais antigo");
  let read = false;
  vi.stubGlobal("fetch", async (url, options) => {
    const respond = (data, headers) => new Response(JSON.stringify(data), { headers });
    if (url === "/api/me") return respond(currentUser);
    if (url === "/api/notifications") return respond([{ ...recent, read }], { "X-Next-Cursor": recent.id });
    if (url === "/api/notifications?before=recent") return respond([older, recent]);
    if (url === "/api/notifications/read" && options.method === "POST") { read = true; return respond({ ok: true }); }
    return respond([]);
  });
  render(<Root />);
  fireEvent.click(await screen.findByRole("button", { name: "Notificações" }));
  fireEvent.change(screen.getByRole("combobox", { name: "Tipo de aviso" }), { target: { value: "comment" } });
  fireEvent.click(await screen.findByRole("button", { name: "Carregar avisos anteriores" }));
  await screen.findByText("Comentário mais antigo");
  expect(screen.queryByText("Aviso recente")).toBeNull();
  expect(screen.queryByRole("button", { name: "Carregar avisos anteriores" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Marcar todas como lidas" }));
  await waitFor(() => expect(screen.queryByText(/Não lida/)).toBeNull());
  fireEvent.change(screen.getByRole("combobox", { name: "Tipo de aviso" }), { target: { value: "all" } });
  expect(screen.getAllByText("Aviso recente")).toHaveLength(1);
  expect(screen.getByText("Comentário mais antigo")).toBeTruthy();
});

it("shows the full unread notification total and can mark older notices even before loading them", async () => {
  localStorage.setItem("datatree_token", "session");
  let count = 104;
  vi.stubGlobal("fetch", async (url, options) => {
    const respond = (data, headers) => new Response(JSON.stringify(data), { headers });
    if (url === "/api/me") return respond(currentUser);
    if (url === "/api/notifications/read" && options.method === "POST") { count = 0; return respond({ ok: true }); }
    if (url === "/api/notifications") return respond([{
      id: "already-read", type: "like", message: "Lida na primeira página", read: true, createdAt: "2026-12-11T12:00:00Z",
    }], { "X-Notifications-Unread": String(count), "X-Next-Cursor": "already-read" });
    return respond([]);
  });
  render(<Root />);
  const bell = await screen.findByRole("button", { name: "Notificações", exact: true });
  await within(bell).findByText("99+");
  expect(document.getElementById(bell.getAttribute("aria-describedby")).textContent.trim()).toBe("104 notificações não lidas");
  fireEvent.click(bell);
  const all = await screen.findByRole("button", { name: "Marcar todas como lidas" });
  expect(all.disabled).toBe(false);
  fireEvent.click(all);
  await waitFor(() => expect(bell.getAttribute("aria-describedby")).toBeNull());
  expect(screen.getByRole("button", { name: "Marcar todas como lidas" }).disabled).toBe(true);
});

it("can skip the menu and moves focus to the destination when navigating with the keyboard", async () => {
  localStorage.setItem("datatree_token", "session");
  api.mockImplementation(async (route) => route === "/me" ? currentUser : []);
  render(<Root />);
  const feed = await screen.findByRole("heading", { name: "Seu feed" });
  const skip = screen.getByRole("link", { name: "Pular para o conteúdo" });
  expect(skip.getAttribute("href")).toBe("#datatree-content");
  skip.focus();
  fireEvent.click(skip, { detail: 0 });
  expect(document.activeElement).toBe(feed);
  expect(window.location.hash).toBe("");
  const explore = screen.getByRole("button", { name: "Explorar", exact: true });
  fireEvent.click(explore, { detail: 0 });
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Explore" }));
  expect(explore.getAttribute("aria-current")).toBe("page");
  fireEvent.click(screen.getByRole("button", { name: "Mais", exact: true }), { detail: 0 });
  const panel = screen.getByRole("group", { name: "Mais opções" });
  fireEvent.click(within(panel).getByRole("button", { name: "Arquivos" }), { detail: 0 });
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Arquivos" }));
  expect(screen.queryByRole("group", { name: "Mais opções" })).toBeNull();
});

it("follows changes to the device theme only in automatic mode", async () => {
  localStorage.setItem("datatree_token", "session");
  localStorage.setItem("datatree_theme", "system");
  let dark = true;
  const original = Object.getOwnPropertyDescriptor(window, "matchMedia");
  const queries = new window.EventTarget();
  Object.defineProperty(queries, "matches", { get: () => dark });
  Object.defineProperty(window, "matchMedia", { configurable: true, value: (media) =>
    media === "(prefers-color-scheme: dark)" ? queries : { matches: false },
  });
  api.mockImplementation(async (route) => route === "/me" ? currentUser : []);
  try {
    render(<Root />);
    fireEvent.click(await screen.findByRole("button", { name: "Configurações", exact: true }));
    expect(screen.getByRole("button", { name: "Seguir o dispositivo" }).getAttribute("aria-pressed")).toBe("true");
    expect(document.documentElement.dataset.theme).toBe("dark");
    dark = false;
    act(() => queries.dispatchEvent(new window.Event("change")));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem("datatree_theme")).toBe("system");
    fireEvent.click(screen.getByRole("button", { name: "Modo escuro" }));
    act(() => queries.dispatchEvent(new window.Event("change")));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem("datatree_theme")).toBe("dark");
  } finally {
    if (original) Object.defineProperty(window, "matchMedia", original);
    else delete window.matchMedia;
  }
});

it("loads a private audio preview on demand, retries and releases it when closed", async () => {
  const file = { id: "private-audio", name: "Gravação privada.wav", size: 128,
    visibility: "private", type: "audio/wav", previewUrl: "/api/files/private-audio/preview" };
  api.mockImplementation(async (route) => route === "/files" ? [file] : []);
  request.mockResolvedValueOnce(new Response(JSON.stringify({ error: "Falha temporária" }), { status: 503 }))
    .mockResolvedValueOnce(new Response(new Blob(["audio"], { type: "audio/wav" })));
  render(<Files onFlash={vi.fn()} />);
  const trigger = await screen.findByRole("button", { name: "Visualizar Gravação privada.wav" });
  expect(request.mock.calls).toHaveLength(0);
  trigger.focus();
  fireEvent.click(trigger);
  const dialog = screen.getByRole("dialog", { name: "Prévia do áudio" });
  expect((await within(dialog).findByRole("alert")).textContent).toContain("Falha temporária");
  fireEvent.click(within(dialog).getByRole("button", { name: "Tentar novamente" }));
  const audio = await within(dialog).findByLabelText(file.name);
  expect(audio.tagName).toBe("AUDIO");
  expect(audio.controls).toBe(true);
  expect(audio.autoplay).toBe(false);
  expect(request.mock.calls.map(([url, options]) => [url, options.cache]))
    .toEqual([[file.previewUrl, "no-store"], [file.previewUrl, "no-store"]]);
  const signal = request.mock.calls[1][1].signal;
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(signal.aborted).toBe(true);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(trigger);
});

it("combines library file type, folder and access without requesting previews or changing files", async () => {
  const fixtures = [
    ["first", "Imagem.JPG", "application/octet-stream", "Faculdade", "private"],
    ["second", "Imagem pública.png", "image/png", "Faculdade", "public"],
    ["doc", "Material final", "application/pdf", "Faculdade", "private"],
    ["archive", "Cópia.zip", "application/zip", "", "private"],
    ["audio", "Aula.ogg", "audio/ogg", "Faculdade", "private"],
    ["fakeName", "Notas.png", "text/plain; charset=utf-8", "Faculdade", "private"],
  ].map(([id, name, type, folder, visibility]) => ({ id, name, type, folder, visibility, size: 10 }));
  api.mockImplementation(async (route) => route === "/files" ? fixtures : []);
  render(<Files onFlash={vi.fn()} />);
  await screen.findByTitle(fixtures[0].name);
  const select = (name, value) => fireEvent.change(screen.getByRole("combobox", { name, exact: true }), { target: { value } });
  const cards = () => [...document.querySelectorAll(".file-card [title]")].map((node) => node.title);
  select("Tipo de arquivo", "image");
  expect(cards()).toEqual([fixtures[0].name, fixtures[1].name]);
  select("Pasta", "folder:Faculdade");
  select("Acesso", "private");
  expect(cards()).toEqual([fixtures[0].name]);
  select("Tipo de arquivo", "document");
  expect(cards()).toEqual([fixtures[2].name, fixtures[5].name]);
  select("Tipo de arquivo", "audio");
  expect(cards()).toEqual([fixtures[4].name]);
  fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
  expect(cards()).toEqual(fixtures.map((file) => file.name));
  select("Tipo de arquivo", "archive");
  expect(cards()).toEqual([fixtures[3].name]);
  expect(request.mock.calls).toHaveLength(0);
  expect(api.mock.calls.map(([route]) => route)).toEqual(["/files"]);
});

it("selects visible files in bulk and excludes hidden selections before confirming a move", async () => {
  const files = [
    { id: "a", name: "Capa.png", type: "image/png" },
    { id: "b", name: "Foto.png", type: "image/png" },
    { id: "c", name: "Notas.pdf", type: "application/pdf" },
  ].map((file) => ({ ...file, size: 10, folder: "Faculdade", visibility: "private" }));
  const updates = [];
  api.mockImplementation(async (route, options) => {
    if (route === "/files") return files;
    if (route === "/files/batch/folder") {
      updates.push(JSON.parse(options.body));
      return { folder: "" };
    }
    return [];
  });
  render(<Files onFlash={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Selecionar arquivos", exact: true }));
  fireEvent.click(screen.getByRole("button", { name: "Selecionar visíveis" }));
  expect(screen.getAllByRole("checkbox").every((box) => box.checked)).toBe(true);
  fireEvent.change(screen.getByRole("combobox", { name: "Tipo de arquivo" }), { target: { value: "image" } });
  expect(screen.getByText("1 arquivo selecionado fora do filtro.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Desmarcar fora do filtro" }));
  expect(screen.queryByText(/selecionado fora do filtro/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Mover selecionados" }));
  const dialog = screen.getByRole("dialog", { name: "Mover arquivos" });
  expect(within(dialog).getAllByRole("listitem").map((row) => row.textContent)).toEqual(["Capa.png", "Foto.png"]);
  expect(updates).toEqual([]);
  fireEvent.change(within(dialog).getByRole("combobox", { name: "Destino" }), { target: { value: "folder:" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Confirmar mudança de pasta" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(updates).toEqual([{ ids: ["a", "b"], folder: "" }]);
});

it("does not partially select a list over the bulk limit", async () => {
  const files = Array.from({ length: 51 }, (_, index) => ({ id: String(index),
    name: `Arquivo ${index}.txt`, size: 10, type: "text/plain", visibility: index === 50 ? "public" : "private" }));
  api.mockImplementation(async (route) => route === "/files" ? files : []);
  render(<Files onFlash={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: "Selecionar arquivos", exact: true }));
  const selectAll = screen.getByRole("button", { name: "Selecionar visíveis" });
  expect(selectAll.disabled).toBe(true);
  expect(screen.getAllByRole("checkbox").every((box) => !box.checked)).toBe(true);
  fireEvent.change(screen.getByRole("combobox", { name: "Acesso" }), { target: { value: "private" } });
  expect(selectAll.disabled).toBe(false);
  fireEvent.click(selectAll);
  expect(screen.getAllByRole("checkbox").filter((box) => box.checked)).toHaveLength(50);
});

it("keeps an opened comment and draft through a failed feed refresh, then retries in place", async () => {
  localStorage.setItem("datatree_token", "session");
  const pending = deferred();
  const post = { id: "retained-feed", author: alice, content: "Publicação já carregada", comments: 1, likes: 0 };
  const reply = { id: "feed-loaded-comment", user: bruno, text: "Comentário já aberto" };
  let loads = 0;
  api.mockImplementation(async (route) => {
    if (route === "/me") return currentUser;
    if (route === "/feed") return [post];
    if (route === "/posts/retained-feed/comments") return [reply];
    return [];
  });
  vi.stubGlobal("fetch", async (url, options) => {
    if (url === "/api/feed" && ++loads === 2) return pending.promise;
    const body = await api(url.replace(/^\/api/, ""), options);
    return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
  });
  render(<Root />);
  await screen.findByText(post.content);
  fireEvent.click(screen.getByRole("button", { name: "Comentários (1)" }));
  const comment = await screen.findByText(reply.text);
  const draft = screen.getByPlaceholderText("Escreva um comentário…");
  fireEvent.change(draft, { target: { value: "Rascunho no feed" } });
  fireEvent.click(screen.getByRole("button", { name: "Atualizar Feed" }));
  expect(screen.getByText(reply.text)).toBe(comment);
  await act(async () => pending.resolve(new Response(JSON.stringify({ error: "Falha temporária" }), { status: 503 })));
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("O feed já carregado continua abaixo.");
  expect(screen.getByText(reply.text)).toBe(comment);
  fireEvent.click(within(alert).getByRole("button", { name: "Tentar novamente" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Atualizar Feed" }).disabled).toBe(false));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(draft.value).toBe("Rascunho no feed");
  expect(screen.getByText(reply.text)).toBe(comment);
});

it("keeps a failed scope separate from previously loaded feed posts", async () => {
  localStorage.setItem("datatree_token", "session");
  api.mockImplementation(async (route) => {
    if (route === "/me") return currentUser;
    if (route === "/feed") return [{ id: "community-only", author: alice, content: "Só comunidade", comments: 0, likes: 0 }];
    return [];
  });
  vi.stubGlobal("fetch", async (url, options) => {
    if (url === "/api/feed?scope=following")
      return new Response(JSON.stringify({ error: "Não foi possível abrir Seguindo" }), { status: 503 });
    return new Response(JSON.stringify(await api(url.replace(/^\/api/, ""), options)));
  });
  render(<Root />);
  await screen.findByText("Só comunidade");
  fireEvent.click(screen.getByRole("button", { name: "Seguindo", exact: true }));
  expect((await screen.findByRole("alert")).textContent).toContain("Não foi possível abrir Seguindo");
  expect(screen.queryByText("Só comunidade")).toBeNull();
});

it("keeps the file library filters across app navigation but not a new session mount", async () => {
  const fixtures = [
    { id: "notes", name: "Notas de matemática.txt", visibility: "private", folder: "Faculdade", size: 12 },
    { id: "other", name: "Lista de exercícios.txt", visibility: "public", folder: "Pessoal", size: 20 },
  ];
  localStorage.setItem("datatree_token", "session");
  api.mockImplementation(async (route) => route === "/me" ? currentUser : route === "/files" ? fixtures : []);
  const app = render(<Root />);
  const open = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Arquivos", exact: true }));
    await screen.findByTitle("Notas de matemática.txt");
  };
  await open();
  fireEvent.change(screen.getByRole("searchbox", { name: "Buscar nos meus arquivos" }), { target: { value: "matematica" } });
  fireEvent.change(screen.getByRole("combobox", { name: "Pasta", exact: true }), { target: { value: "folder:Faculdade" } });
  fireEvent.change(screen.getByRole("combobox", { name: "Acesso" }), { target: { value: "private" } });
  fireEvent.change(screen.getByRole("combobox", { name: "Tipo de arquivo" }), { target: { value: "document" } });
  fireEvent.change(screen.getByRole("combobox", { name: "Ordenar por" }), { target: { value: "size" } });
  fireEvent.click(screen.getByRole("button", { name: "Feed", exact: true }));
  await open();
  expect(screen.getByRole("searchbox", { name: "Buscar nos meus arquivos" }).value).toBe("matematica");
  expect(screen.getByRole("combobox", { name: "Pasta", exact: true }).value).toBe("folder:Faculdade");
  expect(screen.getByRole("combobox", { name: "Acesso" }).value).toBe("private");
  expect(screen.getByRole("combobox", { name: "Tipo de arquivo" }).value).toBe("document");
  expect(screen.getByRole("combobox", { name: "Ordenar por" }).value).toBe("size");
  expect(screen.queryByTitle("Lista de exercícios.txt")).toBeNull();
  app.unmount();
  render(<Root />);
  await open();
  expect(screen.getByRole("searchbox", { name: "Buscar nos meus arquivos" }).value).toBe("");
  expect(screen.getByRole("combobox", { name: "Tipo de arquivo" }).value).toBe("all");
  expect(screen.getByTitle("Lista de exercícios.txt")).toBeTruthy();
});

it("retains a separate reply draft for a post and does not duplicate its in-progress send", async () => {
  localStorage.setItem("datatree_token", "session");
  const pending = deferred();
  const sent = [];
  const posts = ["post-one", "post-two"].map((id) => ({ id, content: id, author: alice, likes: 0, comments: 1 }));
  const parent = { id: "reply-root", user: bruno, text: "Comentário original" };
  let saved = false;
  api.mockImplementation(async (route, options) => {
    if (route === "/me") return currentUser;
    if (route === "/feed") return posts;
    if (route === "/posts/post-one/comments") {
      if (options.method === "POST") { sent.push(JSON.parse(options.body)); return pending.promise; }
      return saved ? [parent, { id: "saved", parentId: parent.id, user: currentUser, text: "Resposta em edição" }] : [parent];
    }
    return [];
  });
  render(<Root />);
  const post = async (id) => (await screen.findByText(id, { exact: true })).closest("article");
  const one = async () => {
    const card = await post("post-one");
    const expand = within(card).getByRole("button", { name: /Comentários/ });
    if (expand.getAttribute("aria-expanded") === "false") fireEvent.click(expand);
    return card;
  };
  let card = await one();
  fireEvent.click(await within(card).findByRole("button", { name: /Responder ao comentário de Bruno/ }));
  fireEvent.change(within(card).getByPlaceholderText("Escreva sua resposta…"), { target: { value: "Resposta em edição" } });
  const other = await post("post-two");
  fireEvent.click(within(other).getByRole("button", { name: /Comentários/ }));
  expect(within(other).getByPlaceholderText("Escreva um comentário…").value).toBe("");
  const away = () => {
    fireEvent.click(screen.getByRole("button", { name: "Explorar", exact: true }));
    fireEvent.click(screen.getByRole("button", { name: "Feed", exact: true }));
  };
  away();
  card = await one();
  expect(within(card).getByPlaceholderText("Escreva sua resposta…").value).toBe("Resposta em edição");
  expect(sent).toHaveLength(0);
  fireEvent.click(within(card).getByRole("button", { name: "Enviar" }));
  away();
  card = await one();
  expect(within(card).getByRole("button", { name: "Enviando…" }).disabled).toBe(true);
  expect(sent).toEqual([{ text: "Resposta em edição", parentId: parent.id }]);
  saved = true;
  await act(async () => pending.resolve({ id: "saved" }));
  expect(await within(card).findByText("Resposta em edição", { exact: true })).toBeTruthy();
  expect(within(card).getByPlaceholderText("Escreva um comentário…").value).toBe("");
  expect(sent).toHaveLength(1);
});
