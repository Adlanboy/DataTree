// The location policy remains queryable for authorization and minor safeguards.
// Do not expose the authenticated envelope in public profiles or search results.
export const resumeContext = row => JSON.stringify(["profile-resume-v1",row.user_id]);

export function protectResumes(db,fields) {
  const seal = (user_id,resume) => fields.seal(JSON.stringify(resume),resumeContext({user_id}));
  const open = (user_id,sealed) => JSON.parse(fields.open(sealed,resumeContext({user_id})));
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='index' AND name='pending_resume_fields'").get()) {
    const pending=db.prepare(`SELECT user_id,resume FROM profile_identity INDEXED BY pending_resume_fields
      WHERE sealed IS NULL LIMIT 64`);
    const save=db.prepare("UPDATE profile_identity SET resume='{}',sealed=? WHERE user_id=?");
    const batch=db.transaction(()=>{
      const rows=pending.all();
      for (const row of rows) save.run(seal(row.user_id,JSON.parse(row.resume)),row.user_id);
      return rows.length;
    });
    while (batch.immediate()===64) { /* resume from unconverted rows */ }
    db.exec("DROP INDEX pending_resume_fields");
  }
  return {seal,open};
}
