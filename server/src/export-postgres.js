import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { verifyBackup } from "./pilot-backup-integrity.js";

// Offline staging only. Never execute user-supplied SQLite DDL on PostgreSQL.
const schema = "datatree_import";
const self = fileURLToPath(import.meta.url);
const repository = fs.realpathSync(path.resolve(path.dirname(self),"../.."));
const types = new Map([
  ["INTEGER","BIGINT"],["TEXT","TEXT"],["BLOB","BYTEA"],["REAL","DOUBLE PRECISION"],
]);
const actions = new Set(["NO ACTION","RESTRICT","CASCADE","SET NULL"]);

function quote(name) {
  if (typeof name !== "string" || !/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(name))
    throw new Error("Identificador incompatível com PostgreSQL.");
  return '"' + name + '"';
}
const tableName = name => schema + "." + quote(name);
const list = names => names.map(quote).join(", ");
function encode(value, type) {
  if (value === null) return "NULL";
  if (type === "INTEGER" && typeof value === "bigint") return String(value);
  if (type === "REAL" && Number.isFinite(value)) return String(value);
  if (type === "BLOB" && Buffer.isBuffer(value))
    return `decode('${value.toString("hex")}','hex')`;
  if (type === "TEXT" && typeof value === "string" && !value.includes("\0"))
    return `convert_from(decode('${Buffer.from(value).toString("hex")}','hex'),'UTF8')`;
  throw new Error("Valor incompatível com o tipo declarado. Corrija a cópia antes de exportar.");
}

function describe(db, table) {
  const columns = db.prepare("SELECT * FROM pragma_table_xinfo(?) ORDER BY cid").all(table.name);
  const rowid = !table.wr;
  if (rowid && columns.some(col=>["rowid","_rowid_","oid"].includes(col.name.toLowerCase())))
    throw new Error("Coluna oculta rowid em conflito.");
  if (rowid) columns.unshift({ name:"rowid", type:"INTEGER", notnull:1 });
  const definition = columns.map(column => {
    if (!types.has(column.type) || column.hidden) throw new Error("Tipo ou coluna não suportada.");
    return quote(column.name) + " " + types.get(column.type) + (column.notnull ? " NOT NULL" : "");
  });
  if (rowid) definition.push('UNIQUE ("rowid")');
  const primary = columns.filter(col => col.pk).sort((a,b) => a.pk-b.pk).map(col=>col.name);
  if (primary.length) definition.push(`PRIMARY KEY (${list(primary)})`);
  const skipped = [];
  for (const idx of db.prepare("SELECT * FROM pragma_index_list(?)").all(table.name)) {
    if (idx.origin === "pk" || !idx.unique) continue;
    const keys = db.prepare("SELECT name FROM pragma_index_info(?) ORDER BY seqno").all(idx.name).map(col => col.name);
    if (table.name === "appeals" && idx.name === "appeal_open" && idx.partial && keys.join() === "user_id") {
      // A fixed translation of DataTree migration 2 avoids executing SQLite DDL in PostgreSQL.
      continue;
    }
    if (idx.partial || keys.includes(null)) {
      skipped.push(idx.name);
      continue;
    }
    definition.push(`UNIQUE (${list(keys)})`);
  }
  const foreign = db.prepare("SELECT * FROM pragma_foreign_key_list(?) ORDER BY id,seq").all(table.name);
  const links = Object.values(Object.groupBy(foreign, fk => fk.id)).map(parts => {
    const fk = parts[0];
    if (!actions.has(fk.on_delete) || !actions.has(fk.on_update)) throw new Error("Ação referencial não suportada.");
    const keys = parts.every(part => part.to === null) ? "" : "(" + list(parts.map(part=>part.to)) + ")";
    return `ALTER TABLE ${tableName(table.name)} ADD FOREIGN KEY (${list(parts.map(part=>part.from))}) REFERENCES ${tableName(fk.table)}${keys} ON UPDATE ${fk.on_update} ON DELETE ${fk.on_delete};`;
  });
  return { name:table.name, columns, definition, links, skipped };
}

export function exportSql(db, write) {
  const line = sql => write(sql+"\n");
  return db.transaction(() => {
    if (db.pragma("quick_check",{ simple:true }) !== "ok" || db.pragma("foreign_key_check").length)
      throw new Error("A cópia SQLite não passou na verificação de integridade.");
    const tables = db.prepare(`SELECT name,wr FROM pragma_table_list
      WHERE schema='main' AND type='table' AND name NOT GLOB 'sqlite_*' AND name<>'dt_search_keys'
      ORDER BY name`).all().map(table => describe(db,table));
    if (!tables.some(t=>t.name==="users")) throw new Error("Não foi encontrado o esquema do DataTree.");
    line("BEGIN;");
    line("SET LOCAL search_path TO pg_catalog;");
    line("CREATE SCHEMA datatree_import;");
    line("REVOKE ALL ON SCHEMA datatree_import FROM PUBLIC;");
    let total = 0;
    for (const { name,definition,columns } of tables) {
      line(`CREATE TABLE ${tableName(name)} (\n  ${definition.join(",\n  ")}\n);`);
      const names = list(columns.map(col=>col.name));
      const statement = db.prepare(`SELECT ${names} FROM ${quote(name)}`).raw().safeIntegers();
      for (const row of statement.iterate()) {
        const values = row.map((value,i)=>encode(value,columns[i].type));
        line(`INSERT INTO ${tableName(name)} VALUES (${values.join(",")});`);
        total++;
      }
    }
    // Defer foreign keys until all rows exist, including cycles and self references.
    for (const table of tables) for (const constraint of table.links) line(constraint);
    if (tables.some(table=>table.name==="appeals"))
      line("CREATE UNIQUE INDEX appeal_open ON datatree_import.appeals(user_id) WHERE reviewed_at IS NULL;");
    line("COMMIT;");
    return { tables:tables.length, rows:total, omittedUniqueIndexes:tables.flatMap(table=>table.skipped) };
  })();
}

function below(target, root) {
  const rel = path.relative(root,target);
  return !rel || (!path.isAbsolute(rel) && rel !== ".." && !rel.startsWith(".."+path.sep));
}

export async function exportBackup(source,destination) {
  if (!source || !destination || !destination.endsWith(".sql")) throw new Error("Informe um backup v2 e um novo arquivo .sql.");
  const root = fs.realpathSync(source);
  const output = path.join(fs.realpathSync(path.dirname(destination)),path.basename(destination));
  if (below(output,repository) || below(output,root)) throw new Error("Escolha um destino fora do projeto e do backup.");
  await verifyBackup(root);
  const db = new Database(path.join(root,"data","datatree.sqlite"),{ readonly:true, fileMustExist:true });
  try {
    const fd = fs.openSync(output,"wx",0o600);
    try {
      const result = exportSql(db, sql => fs.writeFileSync(fd,sql));
      fs.fsyncSync(fd);
      return result;
    } catch (failure) {
      fs.unlinkSync(output);
      throw failure;
    } finally { fs.closeSync(fd); }
  } finally { db.close(); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === self) {
  try {
    const result = await exportBackup(process.argv[2],process.argv[3]);
    console.log("Importação de homologação preparada.",JSON.stringify(result));
  } catch (error) {
    console.error("Exportação interrompida.",error.message);
    process.exitCode = 1;
  }
}
