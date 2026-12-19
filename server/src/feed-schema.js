// Only the author may read a scheduled post or retrieve an expired story from
// their archive. Keep this predicate ahead of LIMIT in every reader.
export const unblocked = (other) => `NOT EXISTS (
  SELECT 1 FROM message_blocks WHERE
    (blocker_id=@viewer AND blocked_id=${other}) OR
    (blocked_id=@viewer AND blocker_id=${other})
)`;

export const mutual = (other) => `EXISTS (
  SELECT 1 FROM follows a JOIN follows b ON a.follower_id=b.following_id AND b.follower_id=a.following_id
  WHERE a.follower_id=@viewer AND a.following_id=${other}
)`;

export function foldTerm(input) {
  return (input || "").normalize("NFKD").replace(/[\p{M}\p{Cf}]/gu, "").toLowerCase().trim();
}

const permittedWords = (value) => `NOT EXISTS (
  SELECT 1 FROM feed_filters ff WHERE ff.user_id=@viewer AND instr(feed_fold(${value}),ff.term)>0
)`;

// Restricted authors can still see their own comments. Re-evaluate on each
// read, including counts, replies, likes and moderation report submissions.
export const commentVisibility = (alias) => `(${alias}.user_id=@viewer OR (
  ${unblocked(alias + ".user_id")} AND ${permittedWords(alias + ".text")}
  AND NOT EXISTS (
    SELECT 1 FROM feed_restrictions rstr JOIN posts host ON host.author_id=rstr.owner_id
    WHERE host.id=${alias}.post_id AND rstr.target_id=${alias}.user_id
  )
))`;

export const postVisibility = `p.removed_at IS NULL AND (
  p.author_id=@viewer OR (
    (u.public_profile=1 OR EXISTS (SELECT 1 FROM profile_access pa WHERE pa.user_id=u.id AND pa.viewer_id=@viewer))
    AND u.banned_at IS NULL AND (u.suspended_until IS NULL OR u.suspended_until<=@now)
    AND ${unblocked("p.author_id")}
    AND ${permittedWords("p.content")}
    AND (p.publish_at IS NULL OR p.publish_at<=@now)
    AND (p.story_until IS NULL OR p.story_until>@now OR p.highlight=1)
    AND (p.audience='profile' OR (
      ${mutual("p.author_id")} AND (p.audience='friends' OR EXISTS (
        SELECT 1 FROM close_friends cf WHERE cf.owner_id=p.author_id AND cf.user_id=@viewer
      ))
    ))
  )
)`;

export const topic = /^[\p{L}\p{N}_]{1,40}$/u;
export const topicsIn = (content) => [...new Set(
  Array.from((content || "").normalize("NFC").matchAll(/(?:^|[^\p{L}\p{N}_])#([\p{L}\p{N}_]{1,40})(?![\p{L}\p{N}_])/gu),
    (match) => match[1].toLowerCase())
)].slice(0, 20);

export function migrateFeed(db) {
  db.function("feed_fold", { deterministic: true }, foldTerm);
  db.transaction(() => {
    const columns = new Set(db.prepare("PRAGMA table_info(posts)").all().map((item) => item.name));
    const additions = {
      audience: "TEXT NOT NULL DEFAULT 'profile' CHECK(audience IN ('profile','friends','close'))",
      place: "TEXT NOT NULL DEFAULT ''",
      publish_at: "TEXT",
      sensitive: "INTEGER NOT NULL DEFAULT 0",
      story_until: "TEXT",
      highlight: "INTEGER NOT NULL DEFAULT 0",
      quote_id: "TEXT REFERENCES posts(id) ON DELETE SET NULL",
    };
    for (const [key, type] of Object.entries(additions))
      if (!columns.has(key)) db.exec(`ALTER TABLE posts ADD COLUMN ${key} ${type}`);
    db.exec(`
      CREATE TABLE IF NOT EXISTS feed_filters (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        term TEXT NOT NULL, PRIMARY KEY(user_id,term)
      );
      CREATE TABLE IF NOT EXISTS feed_restrictions (
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        target_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        CHECK(owner_id<>target_id), PRIMARY KEY(owner_id,target_id)
      );
      CREATE TABLE IF NOT EXISTS close_friends (
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        PRIMARY KEY(owner_id,user_id)
      );
      CREATE TABLE IF NOT EXISTS feed_interests (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        topic TEXT NOT NULL, PRIMARY KEY(user_id,topic)
      );
      CREATE TABLE IF NOT EXISTS post_topics (
        post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        topic TEXT NOT NULL, PRIMARY KEY(post_id,topic)
      );
      CREATE INDEX IF NOT EXISTS idx_post_topics ON post_topics(topic,post_id);
      CREATE TABLE IF NOT EXISTS post_images (
        post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE,
        image_alt TEXT NOT NULL,
        PRIMARY KEY(post_id,position), UNIQUE(post_id,file_id)
      );
      CREATE TABLE IF NOT EXISTS poll_options (
        post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        position INTEGER NOT NULL, label TEXT NOT NULL,
        PRIMARY KEY(post_id,position)
      );
      CREATE TABLE IF NOT EXISTS poll_votes (
        post_id TEXT NOT NULL, position INTEGER NOT NULL,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        PRIMARY KEY(post_id,user_id),
        FOREIGN KEY(post_id,position) REFERENCES poll_options(post_id,position) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS post_visits (
        post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        viewed_at TEXT NOT NULL,
        PRIMARY KEY(post_id,user_id)
      );
      CREATE INDEX IF NOT EXISTS idx_history_time ON post_visits(user_id,viewed_at DESC,post_id DESC);
      CREATE TABLE IF NOT EXISTS hidden_posts (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        PRIMARY KEY(user_id,post_id)
      );
      CREATE TABLE IF NOT EXISTS post_collaboration (
        post_id TEXT PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        accepted INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS comment_likes (
        comment_id TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        PRIMARY KEY(comment_id,user_id)
      );
      CREATE TABLE IF NOT EXISTS comment_pins (
        post_id TEXT PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
        comment_id TEXT NOT NULL REFERENCES comments(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS comment_images (
        comment_id TEXT PRIMARY KEY REFERENCES comments(id) ON DELETE CASCADE,
        file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_quotes ON posts(quote_id);
      CREATE INDEX IF NOT EXISTS idx_post_images_file ON post_images(file_id);
    `);
    if (!columns.has("audience")) {
      const insert = db.prepare("INSERT OR IGNORE INTO post_topics VALUES (?,?)");
      for (const { id, content } of db.prepare("SELECT id,content FROM posts WHERE instr(content,'#')>0").iterate())
        for (const tag of topicsIn(content)) insert.run(id, tag);
    }
  })();
}
