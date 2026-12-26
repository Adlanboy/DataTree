import React from "react";
import "./setup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { render, screen, fireEvent } from "@testing-library/react";
import { vi } from "./mocks.js";
import Spaces from "../Spaces.jsx";
import SpaceExtensions from "../SpaceExtensions.jsx";

const item = {
  name: "Entregas", version: 1, active: false, id: "entregas", revision: "abc",
  permissions: [{ key: "tasks.status", label: "Situação das tarefas" }, { key: "tasks.dates", label: "Datas" }],
  values: [],
};
const active = { ...item, active: true, values: [{ key: "tasks.open", label: "Em aberto", value: 4 }] };
const owner = { id: "projeto", member: true, mine: true, extensions: [item] };
const toggle = () => fireEvent.click(screen.getByRole("button", { name: "Ativar Entregas" }));

test("exige consentimento, mantém escolhas após falha e revoga a extensão", () => {
  const requests = [];
  const run = (...args) => { requests.push(args); return false; };
  const { rerender } = render(<SpaceExtensions detail={owner} run={run} />);
  fireEvent.click(screen.getByText(/Extensões do espaço/));
  fireEvent.click(screen.getByLabelText("Datas"));
  toggle();
  assert.equal(requests.length, 0);
  fireEvent.click(screen.getByLabelText("Situação das tarefas"));
  toggle();
  const path = "/projeto/extensions/entregas";
  assert.deepEqual(requests[0], [path, "PUT", { revision: "abc", permissions: ["tasks.status", "tasks.dates"] }]);
  toggle();
  assert.deepEqual(requests[0], requests[1]);
  rerender(<SpaceExtensions detail={{ ...owner, extensions: [active] }} run={run} />);
  assert.equal(screen.getByText("Em aberto").nextElementSibling.textContent, "4");
  fireEvent.click(screen.getByRole("button", { name: "Desativar Entregas" }));
  assert.deepEqual(requests.at(-1), [path, "DELETE"]);
  rerender(<SpaceExtensions detail={owner} run={run} />);
  assert.equal(screen.getByLabelText("Datas").checked, false);
  assert.equal(screen.queryByText("Em aberto"), null);
});

test("oculta configurações para membros e painéis para visitantes", () => {
  const detail = { ...owner, mine: false, extensions: [active] };
  const { rerender } = render(<SpaceExtensions detail={detail} />);
  fireEvent.click(screen.getByText(/Extensões do espaço/));
  assert.equal(screen.queryByRole("button"), null);
  assert.ok(screen.getByText("Em aberto"));
  rerender(<SpaceExtensions detail={{ ...detail, member: false }} />);
  assert.equal(screen.queryByText(/Extensões do espaço/), null);
});

test("a página do espaço recarrega a autorização após ativar e desativar", async () => {
  const id = "c57ad552-2a13-4ac7-8bc8-bcd7d979bf13";
  const user = { id: "owner", username: "dona" };
  const group = { ...owner, id, owner: user, name: "Equipe", kind: "team", participants: [user], entries: [] };
  const route = "/api/spaces/" + id;
  const actions = [];
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
  vi.stubGlobal("fetch", async (url, options) => {
    if (url === "/api/spaces/account") return Response.json({ sandbox: false });
    if (url.split("?")[0] === route) return Response.json(group);
    assert.equal(url, route + "/extensions/entregas");
    actions.push(options.method);
    group.extensions = [options.method === "PUT" ? active : item];
    return new Response(null, { status: 204 });
  });
  render(<Spaces user={user} initialSpace={id} onFlash={vi.fn()} />);
  fireEvent.click(await screen.findByText(/Extensões do espaço/));
  for (const checkbox of screen.getAllByRole("checkbox").filter((input) => input.required)) fireEvent.click(checkbox);
  toggle();
  await screen.findByText("Em aberto");
  fireEvent.click(screen.getByRole("button", { name: "Desativar Entregas" }));
  await screen.findByRole("button", { name: "Ativar Entregas" });
  assert.deepEqual(actions, ["PUT", "DELETE"]);
});
