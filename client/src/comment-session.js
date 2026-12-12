const empty = Object.freeze({ text: "", reply: null, sending: false, published: 0 });

// One in-memory store per signed-in app. A send is scoped to its post.
export function createCommentSession() {
  const entries = new Map();
  const subscriptions = new Set();
  const read = (id) => entries.get(id) ?? empty;
  function write(id, next) {
    if (next.text || next.reply || next.sending || next.published) entries.set(id, next);
    else entries.delete(id);
    for (const notify of subscriptions) notify();
  }
  return {
    read,
    subscribe(notify) {
      subscriptions.add(notify);
      return () => subscriptions.delete(notify);
    },
    update(id, patch) {
      const previous = read(id);
      if (previous.sending || Object.keys(patch).every((key) => previous[key] === patch[key])) return;
      write(id, { ...previous, ...patch });
    },
    begin(id) {
      const previous = read(id);
      if (!previous.text.trim() || previous.sending) return null;
      const attempt = { ...previous, sending: true };
      write(id, attempt);
      return attempt;
    },
    finish(id, attempt, success) {
      if (read(id) !== attempt) return;
      write(id, success
        ? { ...empty, published: attempt.published + 1 }
        : { ...attempt, sending: false });
    },
  };
}
