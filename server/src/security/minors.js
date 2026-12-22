// Only the account owner sees the policy. Never return an age in contact responses.
export function minorStatus(db) {
  const check=db.prepare("SELECT 1 FROM profile_identity WHERE user_id=? AND json_extract(policy,'$.age')='minor'");
  return id=>!!check.get(id);
}

// Only SQL identifiers and named placeholders from the application belong
// here. An old public follow is not approval to contact a protected account.
const approvedForMinor = (owner,viewer) => `NOT EXISTS (
  SELECT 1 FROM profile_identity mi
  WHERE mi.user_id=${owner} AND json_extract(mi.policy,'$.age')='minor'
    AND NOT EXISTS (SELECT 1 FROM profile_access ma WHERE ma.user_id=mi.user_id AND ma.viewer_id=${viewer})
)`;

export const approvedMutual = (viewer,other) => `EXISTS (
  SELECT 1 FROM follows a JOIN follows b ON a.follower_id=b.following_id AND b.follower_id=a.following_id
  WHERE a.follower_id=${viewer} AND a.following_id=${other}
    AND ${approvedForMinor("a.follower_id","a.following_id")}
    AND ${approvedForMinor("a.following_id","a.follower_id")}
)`;

// null delegates to ordinary adult settings. Recheck on every use, including
// outstanding invitations and retries of social notifications.
export function protectedContactPolicy(db, minor) {
  const approved=db.prepare(`SELECT 1 WHERE ${approvedMutual("@viewer","@other")}`);
  return (viewer,other) => minor(viewer) || minor(other) ? !!approved.get({viewer,other}) : null;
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
    // Apply the same privacy defaults to existing declarations. Keep card drafts.
    db.exec(`UPDATE users SET public_profile=0,show_on_map=0,latitude=NULL,longitude=NULL
      WHERE id IN ${accounts} AND (public_profile OR show_on_map OR latitude IS NOT NULL OR longitude IS NOT NULL);
      UPDATE profile_cards SET published=0 WHERE published AND user_id IN ${accounts};`);
  }).immediate();
}
