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

// Translate typed constants only. Never copy expressions, collations or
// predicate text from sqlite_schema into the generated PostgreSQL script.
function defaultSQL(column, table, skipped) {
  const value = column.dflt_value;
  if (value == null || /^null$/i.test(value)) return "";
  if (column.type === "TEXT" && /^'(?:[^']|'')*'$/.test(value))
    return " DEFAULT " + encode(value.slice(1,-1).replaceAll("''", "'"), "TEXT");
  if (column.type === "INTEGER" && /^-?\d{1,20}$/.test(value)) {
    const n = BigInt(value);
    if (BigInt.asIntN(64,n) === n) return " DEFAULT " + encode(n,"INTEGER");
  }
  if (column.type === "REAL" && /^-?\d+(?:\.\d+)?$/.test(value) && Number.isFinite(Number(value)))
    return " DEFAULT " + encode(Number(value),"REAL");
  skipped.push(table+"."+column.name);
  return "";
}

function partialFilter(db, idx, columns) {
  if (!idx.partial) return "";
  const ddl = db.prepare("SELECT sql FROM sqlite_schema WHERE type='index' AND name=?").get(idx.name)?.sql;
  const where = /\)\s+WHERE\s+([^()]+)$/i.exec(ddl)?.[1].trim();
  if (!where) return null;
  const conditions = [];
  for (const part of where.split(/\s+AND\s+/i)) {
    const match = /^([a-z_]\w*)\s*(IS\s+(NOT\s+)?NULL|=\s*([01]))$/i.exec(part);
    if (!match || conditions.length >= 8) return null;
    const col = columns.find(c => c.name === match[1]);
    if (!col || (match[4] && col.type!=="INTEGER")) return null;
    const condition = match[4] ? (match[4]==="1" ? " = 1" : " = 0") : match[3] ? " IS NOT NULL" : " IS NULL";
    conditions.push(quote(col.name) + condition);
  }
  return " WHERE " + conditions.join(" AND ");
}

function describe(db, table) {
  const columns = db.prepare("SELECT * FROM pragma_table_xinfo(?) ORDER BY cid").all(table.name);
  const rowid = !table.wr;
  if (rowid && columns.some(col=>["rowid","_rowid_","oid"].includes(col.name.toLowerCase())))
    throw new Error("Coluna oculta rowid em conflito.");
  if (rowid) columns.unshift({ name:"rowid", type:"INTEGER", notnull:1 });
  const skippedDefaults = [];
  const definition = columns.map(column => {
    if (!types.has(column.type) || column.hidden) throw new Error("Tipo ou coluna não suportada.");
    return quote(column.name) + " " + types.get(column.type) + defaultSQL(column,table.name,skippedDefaults) + (column.notnull ? " NOT NULL" : "");
  });
  if (rowid) definition.push('UNIQUE ("rowid")');
  const primary = columns.filter(col => col.pk).sort((a,b) => a.pk-b.pk).map(col=>col.name);
  if (primary.length) definition.push(`PRIMARY KEY (${list(primary)})`);
  const skipped = [], indexes = [], skippedIndexes = [];
  for (const idx of db.prepare("SELECT * FROM pragma_index_list(?) ORDER BY name").all(table.name)) {
    if (idx.origin === "pk") continue;
    const keys = db.prepare('SELECT name, "desc", coll FROM pragma_index_xinfo(?) WHERE "key"=1 ORDER BY seqno').all(idx.name);
    const filter = partialFilter(db,idx,columns);
    if (filter === null || keys.length > 32 || keys.some(k => k.name === null || k.coll !== "BINARY")) {
      (idx.unique ? skipped : skippedIndexes).push(idx.name);
      continue;
    }
    if (idx.unique && !idx.partial) {
      definition.push(`UNIQUE (${list(keys.map(k=>k.name))})`);
      continue;
    }
    const order = keys.map(k => quote(k.name)+(k.desc ? " DESC NULLS LAST" : " ASC NULLS FIRST"));
    indexes.push(`CREATE ${idx.unique ? "UNIQUE " : ""}INDEX ${quote(idx.name)} ON ${tableName(table.name)} (${order.join(", ")})${filter};`);
  }
  const foreign = db.prepare("SELECT * FROM pragma_foreign_key_list(?) ORDER BY id,seq").all(table.name);
  const links = Object.values(Object.groupBy(foreign, fk => fk.id)).map(parts => {
    const fk = parts[0];
    if (!actions.has(fk.on_delete) || !actions.has(fk.on_update)) throw new Error("Ação referencial não suportada.");
    const keys = parts.every(part => part.to === null) ? "" : "(" + list(parts.map(part=>part.to)) + ")";
    return `ALTER TABLE ${tableName(table.name)} ADD FOREIGN KEY (${list(parts.map(part=>part.from))}) REFERENCES ${tableName(fk.table)}${keys} ON UPDATE ${fk.on_update} ON DELETE ${fk.on_delete};`;
  });
  return { name:table.name, columns, definition, links, skipped, indexes, skippedIndexes, skippedDefaults };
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
    for (const table of tables) for (const index of table.indexes) line(index);
    line("COMMIT;");
    return { tables:tables.length, rows:total, omittedUniqueIndexes:tables.flatMap(table=>table.skipped),
      indexes:tables.reduce((n,t)=>n+t.indexes.length,0),
      omittedIndexes:tables.flatMap(table=>table.skippedIndexes),
      omittedDefaults:tables.flatMap(table=>table.skippedDefaults) };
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
