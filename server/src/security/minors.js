// Only the account owner sees the policy. Never return an age in contact responses.
export function minorStatus(db) {
  const check=db.prepare("SELECT 1 FROM profile_identity WHERE user_id=? AND json_extract(policy,'$.age')='minor'");
  return id=>!!check.get(id);
}

export function installMinorSafeguards(db) {
  // Both first-time identity creation and subsequent edits must apply the same
  // restrictions in the profile transaction. Preserve a prior full refusal.
  const guard=condition=>`
    UPDATE users SET message_policy=CASE WHEN message_policy='none' THEN 'none' ELSE 'following' END,
      chat_requests_only=0,show_receipts=0,show_activity=0,activity_epoch=activity_epoch+1
      WHERE id ${condition} AND (message_policy='everyone' OR chat_requests_only OR show_receipts OR show_activity);
    DELETE FROM chat_requests WHERE sender_id ${condition} OR receiver_id ${condition};
    DELETE FROM ai_consent WHERE user_id ${condition} OR contact_id ${condition};`;
  db.transaction(()=>{
    for (const event of ["INSERT","UPDATE"]) db.exec(`
      CREATE TRIGGER IF NOT EXISTS protect_minor_${event} AFTER ${event} ON profile_identity
      WHEN json_extract(NEW.policy,'$.age')='minor'
      BEGIN ${guard("=NEW.user_id")} END;`);
    const accounts="(SELECT user_id FROM profile_identity WHERE json_extract(policy,'$.age')='minor')";
    db.exec(guard("IN "+accounts));
  }).immediate();
}
