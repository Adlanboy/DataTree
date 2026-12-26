import {auditContext,penaltyContext} from "./moderation-fields.js";
import {resumeContext} from "./resume-fields.js";
import {cardContext} from "./card-fields.js";
import {spaceContext} from "./space-content.js";
import {messageContext} from "./message-body.js";
import {filterContext,collectionContext} from "./feed-fields.js";
import {scheduleContext} from "./scheduled-messages.js";
import {appealContext,reportContext,postReportContext,commentReportContext} from "./case-fields.js";
import {indexContext} from "./document-index.js";
import { vault } from "./vault.js";

const markerContext="datatree/field-key/v1";
const markerValue="DataTree field encryption";
const mismatch="Chave de campos incompatível com a cópia restaurada.";

export function verifyFieldKey(db,fields) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='field_key_check'").get()) return;
  const row=db.prepare("SELECT proof FROM field_key_check WHERE id=1").get();
  try {
    if (fields.open(row.proof,markerContext)!==markerValue) throw new Error();
  } catch { throw new Error(mismatch); }
}

const operations=[
  ["moderation_log","sealed",auditContext],
  ["penalty_fields","sealed",penaltyContext],
  ["profile_identity","sealed",resumeContext],
  ["profile_cards","sealed",cardContext],
  ["appeals","sealed",appealContext],
  ["chat_reports","sealed",reportContext],
  ["messages","body_sealed",messageContext],
  ["space_entries","content_sealed",spaceContext],
  ["chat_schedule","sealed",scheduleContext],
  ["feed_filters","sealed",filterContext],
  ["bookmark_collections","sealed",collectionContext],
  ["post_reports","sealed",postReportContext],
  ["comment_reports","sealed",commentReportContext],
  ["document_index","sealed",indexContext],
  ["account_security","totp",row=>"otp:"+row.user_id],
  ["account_security","pending",row=>"otp:"+row.user_id],
  ["root_usage","result",row=>"ai:"+row.user_id],
  ["sessions","device",row=>JSON.stringify(["session",row.user_id,row.id])],
  ["security_events","device",row=>JSON.stringify(["event",row.user_id,row.action,row.at])],
  ["post_drafts","sealed",row=>JSON.stringify(["post-draft-v1",row.owner_id,row.revision])],
];

function writeMarker(db,fields) {
  db.exec("CREATE TABLE IF NOT EXISTS field_key_check(id INTEGER PRIMARY KEY CHECK(id=1), proof TEXT NOT NULL)");
  db.prepare("INSERT OR REPLACE INTO field_key_check VALUES(1,?)").run(fields.seal(markerValue,markerContext));
  verifyFieldKey(db,fields);
}

// Bind the key before the first migration batch. Older databases have no
// marker, so authenticate one existing value per protected column first.
export function bindFieldKey(db,fields) {
  db.transaction(()=>{
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='field_key_check'").get())
      return verifyFieldKey(db,fields);
    for (const [table,column,context] of operations) {
      const columns=db.prepare("PRAGMA table_info("+table+")").all().map(row=>row.name);
      if (!columns.includes(column) || (column==="device" && !columns.includes("device_protected"))) continue;
      const guard=column==="device" ? " AND device_protected=1" : "";
      const row=db.prepare(`SELECT * FROM ${table} WHERE ${column} IS NOT NULL${guard} LIMIT 1`).get();
      if (!row) continue;
      try { fields.open(row[column],context(row)); }
      catch { throw new Error(mismatch); }
    }
    writeMarker(db,fields);
  }).immediate();
}

// Run only on a newly restored, offline copy. The input backup remains immutable.
export function rotateFields(db,previous,next) {
  if (!previous || !next || next.trim().length<32 || previous===next)
    throw new Error("A rotação exige a chave atual e outra chave forte e distinta em NEXT_FIELD_SECRET.");
  const from=vault(previous), to=vault(next);
  verifyFieldKey(db,from);
  return db.transaction(()=>{
    let total=0;
    for (const [table,column,context] of operations) {
      // Pre-encryption pilot backups have no sealed drafts or protected device labels.
      if (column.endsWith("sealed") && !db.prepare("PRAGMA table_info("+table+")").all().some(c=>c.name===column)) continue;
      const guard=column==="device" ? " AND device_protected=1" : "";
      const read=db.prepare(`SELECT rowid AS rid,* FROM ${table}
        WHERE ${column} IS NOT NULL${guard} AND rowid>=? ORDER BY rowid LIMIT 64`).safeIntegers();
      const write=db.prepare(`UPDATE ${table} SET ${column}=? WHERE rowid=?`);
      let cursor=-(1n<<63n);
      for (;;) {
        const batch=read.all(cursor);
        for (const row of batch) {
          if (table==="security_events") row.at=Number(row.at);
          const aad=context(row);
          let sealed;
          try {
            const clear=from.open(row[column],aad);
            sealed=to.seal(clear,aad);
            if (to.open(sealed,aad)!==clear) throw new Error();
          } catch { throw new Error(mismatch); }
          write.run(sealed,row.rid);
          cursor=row.rid;
          total++;
        }
        if(batch.length<64 || cursor===(1n<<63n)-1n) break;
        cursor++;
      }
    }
    writeMarker(db,to);
    return total;
  }).immediate();
}
