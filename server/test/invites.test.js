import test from "node:test";
import assert from "node:assert/strict";
import Database from "better-sqlite3";
import { createInviteStore } from "../src/invites.js";

test("convite vence no limite e a base guarda apenas seu resumo criptográfico", () => {
  const db = new Database(":memory:");
  try {
    const invites = createInviteStore(db);
    const { code, id, expiresAt } = invites.create(1, Date.parse("2026-12-01T12:00:00Z"));
    assert.match(code, /^[a-zA-Z0-9_-]{43}$/);
    assert.notEqual(db.prepare("SELECT key_hash FROM registration_invites WHERE id=?").get(id).key_hash, code);
    assert.equal(invites.list()[0].key_hash, undefined);
    assert.notEqual(invites.validate(code, "2026-12-02T11:59:59.999Z"), null);
    assert.equal(invites.validate(code, expiresAt), null);
    assert.equal(invites.validate(code, "2026-12-02T12:00:01.000Z"), null);
  } finally {
    db.close();
  }
});
