import "./setup.js";
import { it } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { vi } from "./mocks.js";
import { refreshOnEvents, startLiveEvents } from "../live.js";

function lifecycle() {
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible", writable: true });
  Object.defineProperty(navigator, "onLine", { configurable: true, value: true, writable: true });
  return {
    visible(value) {
      document.visibilityState = value ? "visible" : "hidden";
      document.dispatchEvent(new window.Event("visibilitychange"));
    },
    online(value) {
      navigator.onLine = value;
      window.dispatchEvent(new window.Event(value ? "online" : "offline"));
    },
    restore() {
      delete document.visibilityState;
      delete navigator.onLine;
    },
  };
}

it("pauses background refreshes and resumes immediately only when visible and online", async () => {
  const state = lifecycle();
  const target = new window.EventTarget();
  const calls = [];
  const stop = refreshOnEvents({ target, type: "notifications", interval: 15,
    load: async (signal) => { calls.push(signal); } });
  try {
    assert.equal(calls.length, 1);
    state.visible(false);
    assert.equal(calls[0].aborted, true);
    target.dispatchEvent(new window.Event("notifications"));
    await delay(32);
    assert.equal(calls.length, 1);
    state.online(false);
    state.visible(true);
    assert.equal(calls.length, 1);
    state.online(true);
    state.online(true);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].aborted, false);
    await Promise.resolve();
    target.dispatchEvent(new window.Event("notifications"));
    assert.equal(calls.length, 3);
    state.visible(false);
  } finally {
    stop();
    state.restore();
  }
});

it("cancels the live stream when backgrounded and resyncs on a fresh connection", async () => {
  const state = lifecycle();
  const target = new window.EventTarget();
  const connections = [];
  let synced = 0;
  let messages = 0;
  target.addEventListener("resync", () => synced++);
  target.addEventListener("messages", () => messages++);
  vi.stubGlobal("fetch", async (_url, { signal }) => {
    const stream = new ReadableStream({ start(controller) {
      connections.push({ signal, controller });
      signal.addEventListener("abort", () => controller.close());
    } });
    return new Response(stream, { headers: { "Content-Type": "text/event-stream" } });
  });
  const stop = startLiveEvents(target);
  try {
    await delay(0);
    assert.equal(synced, 1);
    state.visible(false);
    assert.equal(connections[0].signal.aborted, true);
    state.online(false);
    state.online(true);
    assert.equal(connections.length, 1);
    state.visible(true);
    await delay(0);
    assert.equal(connections.length, 2);
    assert.equal(synced, 2);
    connections[1].controller.enqueue(new TextEncoder().encode("event: sync\ndata: messages\n\n"));
    await delay(0);
    assert.equal(messages, 1);
    state.online(false);
    assert.equal(connections[1].signal.aborted, true);
  } finally {
    stop();
    state.restore();
  }
});
