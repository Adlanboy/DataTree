import { migrateSubscriptions } from "./space-subscriptions.js";
import { migratePlans } from "./plans.js";

export function migrateSpaces(db) {
  migratePlans(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS spaces (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK(kind IN ('group','community','channel','team','project','store')),
      name TEXT NOT NULL, description TEXT NOT NULL, city TEXT NOT NULL,
      public INTEGER NOT NULL CHECK(public IN (0,1)),
      directory INTEGER NOT NULL CHECK(directory IN (0,1) AND directory<=public),
      parent TEXT REFERENCES spaces(id) ON DELETE SET NULL,
      repository TEXT, created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS spaces_by_owner ON spaces(owner_id,created_at);
    CREATE INDEX IF NOT EXISTS spaces_directory ON spaces(public,created_at);
    CREATE TABLE IF NOT EXISTS space_extensions (
      space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      extension_id TEXT NOT NULL,
      revision TEXT NOT NULL,
      approved_at TEXT NOT NULL,
      PRIMARY KEY(space_id,extension_id)
    );
    CREATE TRIGGER IF NOT EXISTS revoke_space_extensions AFTER UPDATE OF owner_id ON spaces
      WHEN NEW.owner_id<>OLD.owner_id
      BEGIN DELETE FROM space_extensions WHERE space_id=NEW.id; END;
    CREATE TABLE IF NOT EXISTS space_people (
      space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      state TEXT NOT NULL CHECK(state IN ('member','invited','removed')),
      PRIMARY KEY(space_id,user_id)
    );
    CREATE INDEX IF NOT EXISTS spaces_by_member ON space_people(user_id,state);
    CREATE TABLE IF NOT EXISTS space_entries (
      id TEXT PRIMARY KEY, space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK(kind IN ('message','poll','event','task','job','product','service','premium')),
      body TEXT NOT NULL,
      starts_at TEXT, options TEXT, done INTEGER NOT NULL DEFAULT 0,
      post_id TEXT REFERENCES posts(id) ON DELETE SET NULL,
      file_id TEXT REFERENCES files(id) ON DELETE SET NULL,
      origin_id TEXT REFERENCES space_entries(id) ON DELETE SET NULL,
      assignee TEXT REFERENCES users(id) ON DELETE SET NULL,
      cents INTEGER, created_at TEXT NOT NULL,
      request_key TEXT, UNIQUE(author_id,space_id,request_key)
    );
    CREATE INDEX IF NOT EXISTS space_entries_kind ON space_entries(space_id,kind,starts_at);
    CREATE INDEX IF NOT EXISTS space_entries_time ON space_entries(space_id,created_at DESC,id DESC);
    CREATE INDEX IF NOT EXISTS space_entries_file ON space_entries(file_id);
    CREATE INDEX IF NOT EXISTS space_entries_post ON space_entries(post_id);
    CREATE INDEX IF NOT EXISTS space_entries_origin ON space_entries(origin_id);
    CREATE TABLE IF NOT EXISTS space_votes (
      entry_id TEXT NOT NULL REFERENCES space_entries(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      choice INTEGER NOT NULL, PRIMARY KEY(entry_id,user_id)
    );
    CREATE TABLE IF NOT EXISTS space_creators (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      enrolled_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS space_referrals (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      sponsor_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL, CHECK(user_id<>sponsor_id)
    );
    CREATE TABLE IF NOT EXISTS space_test_subscriptions (
      space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL, PRIMARY KEY(space_id,user_id)
    );
    CREATE TABLE IF NOT EXISTS space_reviews (
      entry_id TEXT NOT NULL REFERENCES space_entries(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
      updated_at TEXT NOT NULL, PRIMARY KEY(entry_id,user_id)
    );
    CREATE TABLE IF NOT EXISTS space_test_orders (
      entry_id TEXT NOT NULL REFERENCES space_entries(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      cents INTEGER NOT NULL, created_at TEXT NOT NULL,
      rating INTEGER CHECK(rating BETWEEN 1 AND 5),
      PRIMARY KEY(entry_id,user_id)
    );
    CREATE TRIGGER IF NOT EXISTS revoke_test_license AFTER UPDATE OF visibility,stored_name ON files
    WHEN old.visibility<>new.visibility OR old.stored_name<>new.stored_name
    BEGIN UPDATE space_entries SET file_id=NULL WHERE file_id=new.id AND kind='product'; END;
    CREATE TRIGGER IF NOT EXISTS hide_directory AFTER UPDATE OF public_profile ON users
    WHEN new.public_profile=0 BEGIN UPDATE spaces SET directory=0,public=0 WHERE owner_id=new.id; END;
  `);
  migrateSubscriptions(db);
}
