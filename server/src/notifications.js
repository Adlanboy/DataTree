import { approvedMutual } from "./security/minors.js";
import { installAndroidPush } from "./android-push.js";
import { installNotificationPreferences } from "./notification-preferences.js";

// The identity and feed policies are evaluated at delivery time, after all
// modules have registered their routes. No content travels over the live event.
export function installNotificationDelivery(app, {
  db, auth, invalid, secret, liveEvents, id, now, blocked, restricted, protectedContact, pushSender,
}) {
  const notificationPreferences = installNotificationPreferences(app, { db, auth, invalid });
  const unread=db.prepare("SELECT actor_id,type,link FROM notifications WHERE id=? AND user_id=? AND read_at IS NULL");
  const permitted=(user,actor,type)=> user!==actor && !notificationPreferences.isMuted(user,type) &&
    (!actor || (!blocked(user,actor) && (type!=="message" || protectedContact(user,actor)!==false) && (!["like","comment","repost"].includes(type) || !restricted(user,actor))));
  const eligible=(user,notice)=>{
    const row=unread.get(notice,user);
    if (!row || !permitted(user,row.actor_id,row.type)) return false;
    if (row.type==="message" && row.actor_id && !row.link?.startsWith("space:"))
      return !db.prepare("SELECT 1 FROM chat_notification_mutes WHERE owner_id=? AND contact_id=?").get(user,row.actor_id);
    return true;
  };
  const sendAndroidPush = installAndroidPush(app, { db, auth, secret, eligible, send:pushSender });
  const createNotification = (userId, actorId, type, message, link = "") => {
    if (!permitted(userId,actorId,type)) return;
    const notice=id();
    db.prepare(
      "INSERT INTO notifications (id,user_id,actor_id,type,message,link,created_at) VALUES (?,?,?,?,?,?,?)",
    ).run(notice, userId, actorId, type, message, link, now());
    liveEvents.signal(userId, "notifications");
    sendAndroidPush(userId,notice);
  };
  return { createNotification, readPreferences: notificationPreferences.read };
}

function notificationTarget(row) {
  const space = /^space:([a-zA-Z0-9_-]{1,100})$/.exec(row.link || "");
  if (space && row.type === "message") return {kind:"space", id:space[1]};
  if (["like", "comment", "repost"].includes(row.type)) {
    const pattern = row.type === "comment"
      ? /^post:([a-zA-Z0-9_-]{1,100})(?::comment:([a-zA-Z0-9_-]{1,100}))?$/
      : /^post:([a-zA-Z0-9_-]{1,100})$/;
    const match = pattern.exec(row.link || "");
    return match ? { kind: "post", id: match[1], comments: row.type === "comment",
      ...(match[2] ? { commentId: match[2] } : {}) } : null;
  }
  if (row.type === "message" && row.actor_id && row.username)
    return { kind: "chat", person: { id: row.actor_id, name: row.name, username: row.username } };
  if (row.type === "follow" && row.username)
    return { kind: "profile", person: { name: row.name, username: row.username } };
  return null;
}

export function installNotificationInbox(app, { db, auth, now, liveEvents, invalid }) {
  const notificationPageSize = 50;
  db.exec(`CREATE INDEX IF NOT EXISTS idx_notifications_archive ON notifications(user_id,created_at DESC,id DESC);
    CREATE INDEX IF NOT EXISTS idx_notifications_unread_count ON notifications(user_id) WHERE read_at IS NULL`);
  // Filter before counting and pagination. A blocked conversation or a revoked
  // approval cannot surface through an earlier invitation or message alert.
  const visible = `(n.type!='message' OR n.actor_id IS NULL OR (
    NOT EXISTS (SELECT 1 FROM message_blocks b WHERE
      (b.blocker_id=n.user_id AND b.blocked_id=n.actor_id) OR
      (b.blocker_id=n.actor_id AND b.blocked_id=n.user_id))
    AND (NOT EXISTS (SELECT 1 FROM profile_identity p WHERE p.user_id IN (n.user_id,n.actor_id)
      AND json_extract(p.policy,'$.age')='minor') OR ${approvedMutual("n.user_id","n.actor_id")})
  ))`;
  const countUnreadNotifications = db.prepare(`SELECT COUNT(*) AS count FROM notifications n WHERE user_id=? AND read_at IS NULL AND ${visible}`);
  const notificationBoundary = db.prepare(`SELECT id,created_at FROM notifications n WHERE user_id=? AND id=? AND ${visible}`);
  const notificationPage = (older) => db.prepare(`SELECT n.*,u.name,u.username FROM notifications n
    LEFT JOIN users u ON u.id=n.actor_id WHERE n.user_id=? AND ${visible}
    ${older ? "AND (n.created_at,n.id)<(?,?)" : ""} ORDER BY n.created_at DESC,n.id DESC LIMIT ?`);
  const newestNotifications = notificationPage(false);
  const previousNotifications = notificationPage(true);
  app.get("/api/notifications", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const { before } = req.query;
    let rows;
    if (before === undefined) {
      rows = newestNotifications.all(req.user.id, notificationPageSize + 1);
      res.set("X-Notifications-Unread", String(countUnreadNotifications.get(req.user.id).count));
    } else {
      const anchor = typeof before === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(before)
        && notificationBoundary.get(req.user.id, before);
      if (!anchor) throw invalid("Página de notificações inválida.");
      rows = previousNotifications.all(req.user.id, anchor.created_at, anchor.id, notificationPageSize + 1);
    }
    const hasMore = rows.length > notificationPageSize;
    if (hasMore) rows.pop();
    if (hasMore) res.set("X-Next-Cursor", rows.at(-1).id);
    res.json(
      rows.map((n) => ({
        id: n.id,
        type: n.type,
        message: n.message,
        link: n.link,
        target: notificationTarget(n),
        read: !!n.read_at,
        createdAt: n.created_at,
        actor: n.actor_id ? { name: n.name, username: n.username } : null,
      })),
    );
  });
  const readNotification = db.prepare(`UPDATE notifications AS n SET read_at=? WHERE id=? AND user_id=? AND read_at IS NULL AND ${visible}`);
  const ownNotification = db.prepare(`SELECT 1 FROM notifications n WHERE id=? AND user_id=? AND ${visible}`);
  app.put("/api/notifications/:id/read", auth, (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const args = [req.params.id, req.user.id];
    const updated = readNotification.run(now(), ...args);
    if (updated.changes) liveEvents.signal(req.user.id, "notifications");
    else if (!ownNotification.get(...args)) return res.status(404).json({ error: "Notificação não encontrada." });
    return res.json({ read: true });
  });
  app.post("/api/notifications/read", auth, (req, res) => {
    db.prepare(
      `UPDATE notifications AS n SET read_at=? WHERE user_id=? AND read_at IS NULL AND ${visible}`,
    ).run(now(), req.user.id);
    liveEvents.signal(req.user.id, "notifications");
    res.json({ ok: true });
  });
}
