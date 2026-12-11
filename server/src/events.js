const heartbeats = 15_000;
const maxConnectionsPerUser = 6;
const signals = new Set(["messages", "notifications", "inbox"]);

export function createLiveEvents() {
  const channels = new Map();

  function open(accountId, res, valid) {
    let entries = channels.get(accountId);
    if (entries?.size >= maxConnectionsPerUser)
      return res.status(429).json({ error: "Há várias abas abertas nesta conta." });
    if (!entries) {
      entries = new Set();
      channels.set(accountId, entries);
    }
    res.set({
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "private, no-store, no-transform",
      "X-Accel-Buffering": "no",
    });
    let timer;
    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      clearInterval(timer);
      entries.delete(connection);
      if (!entries.size) channels.delete(accountId);
      if (!res.writableEnded && !res.destroyed) res.end();
    }
    function send(frame) {
      if (closed) return;
      if (!valid() || res.destroyed || res.writableEnded) return close();
      if (!res.write(frame)) {
        res.destroy();
        close();
      }
    }
    const connection = { send, close };
    entries.add(connection);
    res.once("close", close);
    res.once("error", close);
    res.flushHeaders();
    timer = setInterval(() => send(": heartbeat\n\n"), heartbeats);
    timer.unref?.();
    send(": ready\n\n");
  }

  function signal(accountId, type) {
    if (!signals.has(type)) return;
    for (const connection of channels.get(accountId) || [])
      connection.send(`event: sync\ndata: ${type}\n\n`);
  }

  function closeAll() {
    for (const entries of channels.values()) {
      for (const connection of entries) connection.close();
    }
  }

  return { open, signal, closeAll };
}
