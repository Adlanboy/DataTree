const empty = Object.freeze({ text: "", reply: null, file: null, versions: Object.freeze({}) });

// This store belongs to one signed-in app instance. It never writes to disk.
export function createChatSession() {
  const drafts = new Map();
  const listeners = new Set();
  const sendKeys = new WeakMap();
  let send = null;
  let version = 0;
  const emit = () => listeners.forEach((listener) => listener());
  const read = (id) => drafts.get(id) ?? empty;
  const update = (id, patch) => {
    if (!id) return;
    const current = read(id);
    const fields = Object.keys(patch).filter((field) => current[field] !== patch[field]);
    if (!fields.length) return;
    const versions = { ...current.versions };
    for (const field of fields) versions[field] = ++version;
    const next = { ...current, ...patch, versions };
    if (next.text || next.reply || next.file) drafts.set(id, next);
    else drafts.delete(id);
    emit();
  };
  return {
    read, update,
    hasDraft: (id) => drafts.has(id),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    isSending: () => send !== null,
    keyFor(snapshot) {
      if (!sendKeys.has(snapshot)) {
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        sendKeys.set(snapshot, Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join(""));
      }
      return sendKeys.get(snapshot);
    },
    begin() {
      if (send !== null) return null;
      send = Symbol("message send");
      emit();
      return send;
    },
    confirm(id, snapshot) {
      const current = read(id);
      update(id, {
        text: current.versions.text === snapshot.versions.text ? "" : current.text,
        reply: current.versions.reply === snapshot.versions.reply ? null : current.reply,
        file: current.versions.file === snapshot.versions.file ? null : current.file,
      });
    },
    finish(token) {
      if (send !== token) return;
      send = null;
      emit();
    },
  };
}
