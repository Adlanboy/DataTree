import fs from "node:fs";
import { isUtf8 } from "node:buffer";
import { createHash } from "node:crypto";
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
const actions = new Map([["NO ACTION","a"],["RESTRICT","r"],["CASCADE","c"],["SET NULL","n"]]);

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
  if (type === "TEXT" && Buffer.isBuffer(value) && !value.includes(0) && isUtf8(value))
    return `convert_from(decode('${value.toString("hex")}','hex'),'UTF8')`;
  throw new Error("Valor incompatível com o tipo declarado. Corrija a cópia antes de exportar.");
}

// Translate typed constants only. Never copy expressions, collations or
// predicate text from sqlite_schema into the generated PostgreSQL script.
function defaultLiteral(column, table, skipped) {
  const value = column.dflt_value;
  if (value == null || /^null$/i.test(value)) return null;
  if (column.type === "TEXT" && /^'(?:[^']|'')*'$/.test(value))
    return Buffer.from(value.slice(1,-1).replaceAll("''", "'"));
  if (column.type === "INTEGER" && /^-?\d{1,20}$/.test(value)) {
    const n = BigInt(value);
    if (BigInt.asIntN(64,n) === n) return n;
  }
  if (column.type === "REAL" && /^-?\d+(?:\.\d+)?$/.test(value) && Number.isFinite(Number(value)))
    return Number(value);
  skipped.push(table+"."+column.name);
  return null;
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

// Fixed application rules shared by the source preflight and destination.
// Never translate an expression or trigger supplied by a backup.
const protectedColumns = new Map([
  ["moderation_log", "reason = '' AND length(sealed)>0"],
  ["penalty_fields", "length(sealed)>0"],
  ["profile_identity", "resume = '{}' AND length(sealed)>0"],
  ["profile_cards", "title = '' AND description = '' AND theme = '' AND links = '[]' AND length(sealed)>0"],
  ["messages", "text = ''"],
  ["space_entries", `kind IN ('event','job','service','product') OR
    (kind IN ('message','task','poll','premium') AND body = '' AND options IS NULL AND length(content_sealed)>0)`],
  ["chat_schedule", "text = '' AND length(sealed)>0"],
  ["post_drafts", "content = '' AND image_alt = '' AND options = '{}' AND length(sealed)>0"],
  ["bookmark_collections", "name = '' AND length(sealed)>0"],
  ["appeals", "message = '' AND decision IS NULL"],
  ["chat_reports", "details = '' AND excerpt IS NULL"],
  ["post_reports", "details = '' AND content_snapshot IS NULL"],
  ["comment_reports", "details = '' AND content_snapshot IS NULL"],
  ["sessions", "device_protected = 1"],
  ["security_events", "device_protected = 1"],
]);

function protectStaging(db, table) {
  const rule = table.name==="users" && table.columns.some(c=>c.name==="penalty_reason")
    ? "penalty_reason = ''" : protectedColumns.get(table.name);
  const pending = () => new Error("Conclua a proteção de campos em cópia isolada antes de exportar " + table.name + ".");
  if (table.name === "legacy_feed_filters" ||
      (table.name === "feed_filters" && !table.columns.some(c => c.name === "sealed"))) throw pending();
  if (!rule) return;
  let invalid;
  try {
    invalid = db.prepare(`SELECT 1 FROM ${quote(table.name)} WHERE (${rule}) IS NOT TRUE LIMIT 1`).get();
  } catch (error) {
    if (error.code !== "SQLITE_ERROR") throw error;
    throw pending();
  }
  if (invalid) throw pending();
  table.definition.push(`CHECK ((${rule}) IS TRUE)`);
}

function describe(db, table, sequence) {
  const columns = db.prepare("SELECT * FROM pragma_table_xinfo(?) ORDER BY cid").all(table.name);
  const rowid = !table.wr;
  if (rowid && columns.some(col=>["rowid","_rowid_","oid"].includes(col.name.toLowerCase())))
    throw new Error("Coluna oculta rowid em conflito.");
  const sourceIndexes = db.prepare("SELECT * FROM pragma_index_list(?) ORDER BY name").all(table.name);
  const primary = columns.filter(col => col.pk).sort((a,b) => a.pk-b.pk).map(col=>col.name);
  // Only an INTEGER PRIMARY KEY without a separate SQLite primary index aliases
  // rowid. This excludes composite keys and INTEGER PRIMARY KEY DESC.
  const alias = rowid && primary.length === 1 && columns.find(c=>c.pk)?.type === "INTEGER"
    && !sourceIndexes.some(idx => idx.origin === "pk");
  const identity = rowid ? (alias ? primary[0] : "rowid") : null;
  // SQLite retains the high-water mark even after every record was removed.
  // Never interpolate an unchecked value from the writable sqlite_sequence table.
  let highWater = 0n;
  if (alias && sequence) {
    const entries = sequence.all(table.name);
    if (entries.length > 1 || entries.some(({seq})=>typeof seq !== "bigint" || seq < 0n))
      throw new Error("Sequência SQLite inválida em " + quote(table.name) + ".");
    highWater = entries[0]?.seq ?? 0n;
  }
  if (rowid && !alias) columns.unshift({ name:"rowid", type:"INTEGER", notnull:1 });
  const skippedDefaults = [];
  const definition = columns.map(column => {
    if (!types.has(column.type) || column.hidden) throw new Error("Tipo ou coluna não suportada.");
    if (column.name === identity) {
      if (column.dflt_value != null) skippedDefaults.push(table.name+"."+column.name);
      return quote(identity) + " BIGINT GENERATED BY DEFAULT AS IDENTITY";
    }
    const literal = defaultLiteral(column,table.name,skippedDefaults);
    const initial = literal===null ? "" : " DEFAULT " + encode(literal,column.type);
    if (literal!==null) column.defaultDigest = createHash("sha256").update(canonical(literal)).digest("hex");
    return quote(column.name) + " " + types.get(column.type) + initial + (column.notnull ? " NOT NULL" : "");
  });
  if (alias) definition.unshift('"rowid" BIGINT GENERATED ALWAYS AS (' + quote(identity) + ") STORED");
  if (rowid) definition.push('UNIQUE ("rowid")');
  if (primary.length) definition.push(`PRIMARY KEY (${list(primary)})`);
  // PostgreSQL merges equivalent UNIQUE constraints, including a duplicate
  // of the primary key. Their generated names are not part of the contract.
  const unique = new Set(rowid ? ["rowid"] : []);
  const indexKeys = [];
  const skipped = [], indexes = [], skippedIndexes = [];
  for (const idx of sourceIndexes) {
    if (idx.origin === "pk") continue;
    const keys = db.prepare('SELECT name, "desc", coll FROM pragma_index_xinfo(?) WHERE "key"=1 ORDER BY seqno').all(idx.name);
    const filter = partialFilter(db,idx,columns);
    if (filter === null || keys.length > 32 || keys.some(k => k.name === null || k.coll !== "BINARY")) {
      (idx.unique ? skipped : skippedIndexes).push(idx.name);
      continue;
    }
    if (idx.unique && !idx.partial) {
      unique.add(keys.map(k=>k.name).join(","));
      definition.push(`UNIQUE (${list(keys.map(k=>k.name))})`);
      continue;
    }
    const order = keys.map(k => quote(k.name)+(k.desc ? " DESC NULLS LAST" : " ASC NULLS FIRST"));
    // pg_index B-tree option bits are DESC (1) and NULLS FIRST (2).
    const options = keys.map(k=>k.desc ? 1 : 2).join(" ");
    const condition = filter.slice(" WHERE ".length).replaceAll('"',"");
    indexKeys.push([idx.name,!!idx.unique,keys.map(k=>k.name),options,condition].join(":"));
    indexes.push(`CREATE ${idx.unique ? "UNIQUE " : ""}INDEX ${quote(idx.name)} ON ${tableName(table.name)} (${order.join(", ")})${filter};`);
  }
  const primaryKeys = primary.join(",");
  unique.delete(primaryKeys);
  const constraints = [...unique].map(keys=>["u",keys]);
  if (primary.length) constraints.push(["p",primaryKeys]);
  for (const [kind,keys] of constraints)
    indexKeys.push(["#"+kind,true,keys,keys.split(",").map(()=>0).join(" "),""].join(":"));
  const foreign = db.prepare("SELECT * FROM pragma_foreign_key_list(?) ORDER BY id,seq").all(table.name);
  const references = [];
  const links = Object.values(Object.groupBy(foreign, fk => fk.id)).map(parts => {
    const fk = parts[0];
    if (!actions.has(fk.on_delete) || !actions.has(fk.on_update)) throw new Error("Ação referencial não suportada.");
    const keys = parts.every(part => part.to === null) ? "" : "(" + list(parts.map(part=>part.to)) + ")";
    const referenced = keys ? parts.map(part=>part.to)
      : db.prepare("SELECT name FROM pragma_table_info(?) WHERE pk>0 ORDER BY pk").all(fk.table).map(c=>c.name);
    referenced.forEach(quote);
    references.push([parts.map(part=>part.from),fk.table,referenced,actions.get(fk.on_update),actions.get(fk.on_delete)].join(":"));
    return `ALTER TABLE ${tableName(table.name)} ADD FOREIGN KEY (${list(parts.map(part=>part.from))}) REFERENCES ${tableName(fk.table)}${keys} ON UPDATE ${fk.on_update} ON DELETE ${fk.on_delete};`;
  });
  return { name:table.name, identity, alias, highWater, order:identity ? [identity] : primary,
    columns, definition, links, references, skipped, indexes, indexKeys, skippedIndexes, skippedDefaults };
}

// Compare values independently of SQL literal formatting, physical row order
// and database locale. Each row includes its key. Hex cannot contain the
// separator or null marker. This detects copy errors, not malicious SQL edits.
function canonical(value) {
  if (value === null) return "-";
  if (Buffer.isBuffer(value)) return value.toString("hex");
  const bytes = Buffer.allocUnsafe(8);
  if (typeof value === "bigint") bytes.writeBigInt64BE(value);
  else bytes.writeDoubleBE(value === 0 ? 0 : value);
  return bytes.toString("hex");
}

function contentCheck(table, digest) {
  const target = tableName(table.name);
  const fields = table.columns.map(({name,type}) => {
    const key = "t." + quote(name);
    const bytes = { INTEGER:`int8send(${key})`, REAL:`float8send(${key})`,
      TEXT:`convert_to(${key},'UTF8')`, BLOB:key }[type];
    return `coalesce(encode(${bytes},'hex'),'-')`;
  });
  const order = table.order.map(name => {
    const key = "t." + quote(name);
    return table.columns.find(c=>c.name===name).type==="TEXT" ? `convert_to(${key},'UTF8')` : key;
  });
  // Keep only a rolling digest, even for tables too large for string_agg.
  return `  fingerprint := ''::bytea;
  FOR payload IN SELECT convert_to(${fields.join(" || ':' || ")},'UTF8') FROM ${target} t ORDER BY ${order.join(", ")} LOOP
    fingerprint := sha256(fingerprint || payload);
  END LOOP;
  IF fingerprint <> decode('${digest}','hex') THEN RAISE EXCEPTION 'Conteúdo divergente em ${target}'; END IF;`;
}

// Limit parser overhead without accumulating the entire export. SQL values
// are ASCII (text and blobs use hex). An oversized single row travels alone.
function copyRows(db, table, line) {
  const { name, identity, columns } = table;
  const names = list(columns.map(col=>col.name));
  // SQLite can store malformed UTF-8 or a blob in a TEXT column. Extract
  // original bytes before the JS decoder can silently replace invalid bytes.
  const select = columns.map(col=>{
    const key = quote(col.name);
    if (col.type !== "TEXT") return key;
    return `CASE typeof(${key}) WHEN 'text' THEN CAST(${key} AS BLOB) WHEN 'null' THEN NULL ELSE 0 END`;
  });
  const order = table.order.map(key=>quote(key)+" COLLATE BINARY").join(", ");
  const statement = db.prepare(`SELECT ${select.join(", ")} FROM ${quote(name)} ORDER BY ${order}`).raw().safeIntegers();
  const prefix = `INSERT INTO ${tableName(name)} (${names}) VALUES `;
  const key = columns.findIndex(col=>col.name === identity);
  let maximum = table.highWater, count = 0, batch = "";
  let fingerprint = Buffer.alloc(0);
  for (const row of statement.iterate()) {
    const values = row.map((value,i)=>encode(value,columns[i].type));
    fingerprint = createHash("sha256").update(fingerprint).update(row.map(canonical).join(":")).digest();
    const tuple = "(" + values.join(",") + ")";
    if (line && batch && (count % 128 === 0 || batch.length + tuple.length + 1 > 256 * 1024)) {
      line(prefix + batch + ";");
      batch = "";
    }
    if (line) batch += (batch ? "," : "") + tuple;
    if (key >= 0 && row[key] > maximum) maximum = row[key];
    count++;
  }
  if (batch) line(prefix + batch + ";");
  // Explicit imports do not advance PostgreSQL identity sequences.
  if (line && maximum > 0n)
    line(`SELECT setval(pg_get_serial_sequence('${tableName(name)}','${identity}'),${maximum},true);`);
  return { count, maximum, digest:fingerprint.toString("hex") };
}

function columnCheck(table) {
  const target = tableName(table.name);
  const expected = table.columns.map(col => {
    const identity = col.name === table.identity;
    const required = identity || col.pk || col.notnull;
    return `'${col.name}:${types.get(col.type).toLowerCase()}:${required ? "true" : "false"}:${identity ? "d" : ""}::${!!col.defaultDigest}'`;
  });
  if (table.alias) expected.unshift("'rowid:bigint:false::s:true'");
  return `  IF ARRAY(
    SELECT concat(a.attname,':',format_type(a.atttypid,a.atttypmod),':',a.attnotnull::text,':',a.attidentity,':',a.attgenerated,':',a.atthasdef::text)
      FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid
      WHERE a.attrelid='${target}'::regclass AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum
  ) <> ARRAY[${expected.join(",")}] THEN RAISE EXCEPTION 'Colunas divergentes em ${target}'; END IF;`;
}

// Only inspect the deparsed forms of our literals. Never evaluate a destination
// default. A replacement expression yields NULL and fails the comparison.
// PostgreSQL prints negative numbers and large integers as quoted casts.
function defaultCheck(table) {
  const expected = table.columns.filter(c=>c.defaultDigest).map(c=>`'${c.name}:${c.defaultDigest}'`);
  if (!expected.length) return "";
  const target = tableName(table.name);
  return `  IF ARRAY(
    SELECT concat(attname,':',encode(sha256(convert_to(CASE atttypid
      WHEN 'text'::regtype THEN substring(expr FROM
        '^convert_from[(]decode[(]''([0-9a-f]*)''::text, ''hex''::text[)], ''UTF8''::name[)]$')
      WHEN 'bigint'::regtype THEN encode(int8send(coalesce(
        substring(expr FROM '^[0-9]+$'),
        substring(expr FROM '^''(-?[0-9]+)''::(?:integer|bigint)$'))::bigint),'hex')
      WHEN 'double precision'::regtype THEN encode(float8send(coalesce(
        substring(expr FROM '^[0-9]+(?:[.][0-9]+)?$'),
        substring(expr FROM '^''(-?[0-9]+(?:[.][0-9]+)?)''::(?:integer|bigint|numeric)$'))::double precision),'hex')
      END,'UTF8')),'hex'))
    FROM (
      SELECT a.attname,a.attnum,a.atttypid,pg_get_expr(d.adbin,d.adrelid) AS expr
      FROM pg_attribute a JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum
      WHERE a.attrelid='${target}'::regclass AND a.attgenerated='' AND NOT a.attisdropped
    ) defaults ORDER BY attnum
  ) <> ARRAY[${expected}] THEN RAISE EXCEPTION 'Valores padrão divergentes em ${target}'; END IF;`;
}

// Compare ordered key names, not generated constraint names or physical OIDs.
function referenceCheck(table) {
  const target = tableName(table.name);
  const expected = table.references.sort().map(key=>`'${key}'`).join(",");
  const names = prefix=>`(SELECT string_agg(a.attname,',' ORDER BY key.n)
                    FROM unnest(k.${prefix}key) WITH ORDINALITY key(num,n)
                    JOIN pg_attribute a ON a.attrelid=k.${prefix}relid AND a.attnum=key.num)`;
  return `  IF ARRAY(
    SELECT concat(CASE WHEN k.convalidated AND NOT k.condeferrable AND k.confmatchtype='s'
                   AND c.relnamespace='datatree_import'::regnamespace THEN '' ELSE '!' END,
                  ${names("con")},':',c.relname,':',${names("conf")},':',k.confupdtype,':',k.confdeltype) COLLATE "C"
      FROM pg_constraint k JOIN pg_class c ON c.oid=k.confrelid
      WHERE k.conrelid='${target}'::regclass AND k.contype='f' ORDER BY 1
    ) <> ARRAY[${expected}]::text[] THEN RAISE EXCEPTION 'Referências divergentes em ${target}'; END IF;`;
}

// Only compare the B-tree shapes emitted above. All identifiers passed through
// quote(), filters use a fixed grammar, and expression indexes are unsupported.
function indexCheck(table) {
  const target = tableName(table.name);
  const expected = table.indexKeys.sort().map(key=>`'${key}'`).join(",");
  return `  IF ARRAY(
    SELECT concat(CASE WHEN i.indisvalid AND i.indisready AND i.indislive AND i.indimmediate
                   AND i.indnkeyatts=i.indnatts AND i.indexprs IS NULL AND m.amname='btree'
                   THEN coalesce('#'||k.contype::text,c.relname::text) ELSE '!' END,
                  ':',i.indisunique::text,':',
                  (SELECT string_agg(a.attname,',' ORDER BY key.n)
                     FROM unnest(i.indkey) WITH ORDINALITY key(num,n)
                     JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=key.num),
                  ':',i.indoption::text,':',translate(pg_get_expr(i.indpred,i.indrelid),'()"','')) COLLATE "C"
      FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_am m ON m.oid=c.relam
      LEFT JOIN pg_constraint k ON k.conindid=i.indexrelid AND k.contype IN ('p','u')
      WHERE i.indrelid='${target}'::regclass ORDER BY 1
    ) <> ARRAY[${expected}]::text[] THEN RAISE EXCEPTION 'Índices divergentes em ${target}'; END IF;`;
}

export function exportSql(db, write, {verifyOnly=false}={}) {
  const line = sql => write(sql+"\n");
  return db.transaction(() => {
    if (db.pragma("encoding",{simple:true}) !== "UTF-8")
      throw new Error("A homologação exige a codificação UTF-8 do DataTree.");
    if (db.pragma("quick_check",{ simple:true }) !== "ok" || db.pragma("foreign_key_check").length)
      throw new Error("A cópia SQLite não passou na verificação de integridade.");
    const sequence = db.prepare("SELECT 1 FROM main.sqlite_schema WHERE name='sqlite_sequence' AND type='table'").get()
      ? db.prepare("SELECT seq FROM main.sqlite_sequence WHERE name=? LIMIT 2").safeIntegers() : null;
    const tables = db.prepare(`SELECT name,wr FROM pragma_table_list
      WHERE schema='main' AND type='table' AND name NOT GLOB 'sqlite_*' AND name<>'dt_search_keys'
      ORDER BY name`).all().map(table => describe(db,table,sequence));
    if (!tables.some(t=>t.name==="users")) throw new Error("Não foi encontrado o esquema do DataTree.");
    for (const table of tables) protectStaging(db,table);
    line(verifyOnly ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;" : "BEGIN;");
    line("SET LOCAL search_path TO pg_catalog;");
    if (!verifyOnly) {
      line("CREATE SCHEMA datatree_import;");
      line("REVOKE ALL ON SCHEMA datatree_import FROM PUBLIC;");
    }
    let total = 0;
    const checks = [`  IF (SELECT count(*) FROM pg_class WHERE relnamespace='datatree_import'::regnamespace
      AND relkind IN ('r','p','v','m','f')) <> ${tables.length} THEN RAISE EXCEPTION 'Inventário de tabelas divergente'; END IF;`];
    for (const table of tables) {
      const target = tableName(table.name);
      if (!verifyOnly) line(`CREATE TABLE ${target} (\n  ${table.definition.join(",\n  ")}\n);`);
      const {count,digest,maximum} = copyRows(db,table,verifyOnly ? null : line);
      total += count;
      checks.push(columnCheck(table));
      if (verifyOnly) checks.push(defaultCheck(table),indexCheck(table),referenceCheck(table));
      checks.push(`  IF (SELECT count(*) FROM ${target}) <> ${count} THEN RAISE EXCEPTION 'Contagem divergente em ${target}'; END IF;`);
      if (count) checks.push(contentCheck(table,digest));
      if (table.identity) checks.push(`  IF pg_sequence_last_value(pg_get_serial_sequence('${target}','${table.identity}')::regclass)
        IS DISTINCT FROM ${maximum || "NULL"} THEN RAISE EXCEPTION 'Sequência divergente em ${target}'; END IF;`);
    }
    line("DO $datatree$ DECLARE fingerprint bytea; payload bytea; BEGIN\n" + checks.join("\n") + "\nEND $datatree$;");
    // Defer foreign keys until all rows exist, including cycles and self references.
    if (!verifyOnly) {
      for (const table of tables) for (const constraint of table.links) line(constraint);
      for (const table of tables) for (const index of table.indexes) line(index);
    }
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

export async function exportBackup(source,destination,options) {
  if (!source || !destination || !destination.endsWith(".sql")) throw new Error("Informe um backup v2 e um novo arquivo .sql.");
  const root = fs.realpathSync(source);
  const output = path.join(fs.realpathSync(path.dirname(destination)),path.basename(destination));
  if (below(output,repository) || below(output,root)) throw new Error("Escolha um destino fora do projeto e do backup.");
  await verifyBackup(root);
  const db = new Database(path.join(root,"data","datatree.sqlite"),{ readonly:true, fileMustExist:true });
  try {
    const fd = fs.openSync(output,"wx",0o600);
    try {
      const result = exportSql(db, sql => fs.writeFileSync(fd,sql), options);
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
    const args = process.argv.slice(2);
    const verifyOnly = args[0] === "--verify-only";
    if (verifyOnly) args.shift();
    if (args.length !== 2) throw new Error("Use [--verify-only] backup destino.sql.");
    const result = await exportBackup(args[0],args[1],{verifyOnly});
    console.log(verifyOnly ? "Conferência de homologação preparada." : "Importação de homologação preparada.",JSON.stringify(result));
  } catch (error) {
    console.error("Exportação interrompida.",error.message);
    process.exitCode = 1;
  }
}
