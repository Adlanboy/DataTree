import React from "react";
import "./setup.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { fireEvent, render, screen } from "@testing-library/react";
import { LanguagePicker, LocaleProvider } from "../Locale.jsx";
import { notificationText } from "../notificationText.js";
import { Notifications } from "../pages/Notifications.jsx";

test("as descrições são específicas de cada tipo de notificação e do idioma", () => {
  for (const [type, message, translated] of [
    ["like", "curtiu sua publicação.", "liked your post."],
    ["repost", "citou sua publicação.", "quoted your post."],
    ["message", "atribuiu uma tarefa a você.", "assigned a task to you."],
    ["message", "enviou uma mensagem.", "sent you a message."],
    ["comment", "respondeu ao seu comentário.", "replied to your comment."],
    ["follow", "aceitou seu pedido para seguir.", "accepted your follow request."],
  ]) {
    assert.equal(notificationText({ type, message }, "en"), translated);
    assert.equal(notificationText({ type, message }, "pt-BR"), message);
    assert.equal(notificationText({ type: "other", message }, "en"), message);
  }
  for (const message of ["curtiu sua publicação.", "enviou uma mensagem. Algo extra", "constructor", "Editar"]) {
    assert.equal(notificationText({ type: "message", message }, "en"), message);
  }
  assert.equal(notificationText({ type: "__proto__", message: "toString" }, "en"), "toString");
});

test("o idioma da notificação muda sem alterar o nome, o destino nem a versão recebida da API", () => {
  const message = "curtiu sua publicação.";
  const item = Object.freeze({ id: "n1", type: "like", message, read: false, createdAt: "2026-01-01T10:00:00Z",
    actor: { name: message, username: "ana" }, target: { kind: "post", id: "p1" } });
  let opened, marked;
  render(<LocaleProvider>
    <LanguagePicker/>
    <Notifications items={[item]} filter={{ type: "like", unread: true }} unreadCount={1}
      onOpenNotification={value => { opened = value; }} onMarkNotification={value => { marked = value; }}/>
  </LocaleProvider>);
  const row = screen.getByRole("article");
  assert.equal(row.textContent.split(message).length, 3);
  fireEvent.change(screen.getByLabelText("Idioma"), { target: { value: "en" } });
  assert.match(row.textContent, /curtiu sua publicação\. liked your post\./);
  fireEvent.click(screen.getByRole("button", { name: message }));
  assert.deepEqual(opened.target, { kind: "profile", person: item.actor });
  fireEvent.click(screen.getByRole("button", { name: "View post" }));
  assert.equal(opened, item);
  fireEvent.click(screen.getByRole("button", { name: "Mark as read" }));
  assert.equal(marked, item);
  fireEvent.change(screen.getByLabelText("Language"), { target: { value: "pt-BR" } });
  assert.equal(row.textContent.split(message).length, 3);
});
