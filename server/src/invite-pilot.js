import path from "node:path";
import { parseArgs } from "node:util";
import Database from "better-sqlite3";
import { createInviteStore } from "./invites.js";
import { lockStorage, pilotStorage } from "./pilot-config.js";

const action = process.argv[2];
try {
  if (!["create", "list", "revoke"].includes(action))
    throw new Error("Use create [--days 7], list ou revoke --id ID_DO_CONVITE.");
  const { values } = parseArgs({
    args: process.argv.slice(3),
    options: action === "create" ? { days: { type: "string", default: "7" } }
      : action === "revoke" ? { id: { type: "string" } } : {},
  });
  if (action === "revoke" && !/^[0-9a-f-]{36}$/.test(values.id || ""))
    throw new Error("Use o ID apresentado por list, não o código do convite.");
  if (action === "create" && !/^([1-9]|[12][0-9]|30)$/.test(values.days))
    throw new Error("Use de 1 a 30 dias de validade.");
  const { data } = pilotStorage({ create: action === "create" });
  const lock = lockStorage(data);
  let db;
  try {
    db = new Database(path.join(data, "datatree.sqlite"), { fileMustExist: action !== "create" });
    const store = createInviteStore(db);
    if (action === "create") {
      const { id, code, expiresAt } = store.create(Number(values.days));
      console.log(`ID: ${id}\nVálido até (UTC): ${expiresAt}\nCódigo: ${code}\nO código aparece só aqui. Envie-o em privado.`);
    } else if (action === "list") {
      const rows = store.list();
      const time = new Date().toISOString();
      if (!rows.length) console.log("Nenhum convite.");
      for (const row of rows) {
        const status = row.used_at ? "usado" : row.revoked_at ? "revogado" : row.expires_at <= time ? "vencido" : "ativo";
        console.log(`${row.id} · ${status} · vence em ${row.expires_at}`);
      }
    } else {
      if (!store.revoke(values.id)) throw new Error("Nenhum convite ativo encontrado com este ID.");
      console.log("Convite revogado.");
    }
  } finally {
    try { db?.close(); } finally { lock.release(); }
  }
} catch (error) {
  console.error(`Convites: ${error.message}`);
  process.exitCode = 1;
}
