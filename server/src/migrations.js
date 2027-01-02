// Legacy modules keep idempotent startup DDL. Numbered migrations are immutable.
const migrations = [
  [1, 'security', `
    CREATE TABLE sessions (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      device TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
      revoked_at INTEGER, last_seen INTEGER NOT NULL
    );
    CREATE INDEX sessions_user ON sessions(user_id,expires_at);
    CREATE TABLE account_security (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      verified_at INTEGER, totp TEXT, pending TEXT, pending_until INTEGER, last_otp INTEGER,
      google_id TEXT UNIQUE, reject_legacy INTEGER DEFAULT 0
    );
    CREATE TABLE security_events(
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, action TEXT NOT NULL,
      device TEXT NOT NULL, at INTEGER NOT NULL
    );
    CREATE INDEX events_user ON security_events(user_id,at DESC);
    CREATE TABLE email_codes (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, purpose TEXT NOT NULL,
      hash TEXT NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY(user_id,purpose)
    );
    CREATE TABLE passkeys(
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      public_key BLOB NOT NULL, counter INTEGER NOT NULL, created_at INTEGER NOT NULL
    );`],
  [2, 'root', `
    CREATE TABLE root_usage (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      at INTEGER NOT NULL, operation TEXT NOT NULL, provider TEXT NOT NULL,
      result TEXT
    );
    CREATE INDEX root_usage_user ON root_usage(user_id,at DESC);
    CREATE TABLE appeals (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      message TEXT NOT NULL, created_at INTEGER NOT NULL, reviewed_at INTEGER,
      reviewer TEXT, decision TEXT
    );
    CREATE UNIQUE INDEX appeal_open ON appeals(user_id) WHERE reviewed_at IS NULL;`],
  [3, 'erasure_queue', `
    CREATE TABLE IF NOT EXISTS erasure_queue(
      name TEXT NOT NULL, temporary INTEGER NOT NULL, PRIMARY KEY(name,temporary)
    );`],
  [4, 'protected_devices', `
    ALTER TABLE sessions ADD COLUMN device_protected INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE security_events ADD COLUMN device_protected INTEGER NOT NULL DEFAULT 0;
    CREATE INDEX legacy_devices ON sessions(device_protected) WHERE device_protected=0;
    CREATE INDEX legacy_events ON security_events(device_protected) WHERE device_protected=0;`],
  [5, 'protected_appeals', `
    ALTER TABLE appeals ADD COLUMN sealed TEXT;
    CREATE INDEX appeal_history ON appeals(user_id,created_at DESC);`],
  [6, 'protected_schedule', `
      CREATE TABLE IF NOT EXISTS chat_schedule (
        id TEXT PRIMARY KEY, sender_id TEXT REFERENCES users(id) ON DELETE CASCADE,
        receiver_id TEXT REFERENCES users(id) ON DELETE CASCADE, text TEXT NOT NULL, send_at TEXT NOT NULL,
        client_key TEXT NOT NULL, failed INTEGER DEFAULT 0, UNIQUE(sender_id,client_key)
      );
      ALTER TABLE chat_schedule ADD COLUMN sealed TEXT;
      CREATE INDEX IF NOT EXISTS idx_chat_schedule ON chat_schedule(send_at) WHERE failed=0;
    `],
  [7, 'protected_feed_preferences', `
    CREATE TABLE IF NOT EXISTS feed_filters (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      term TEXT NOT NULL, PRIMARY KEY(user_id,term)
    );
    ALTER TABLE feed_filters RENAME TO legacy_feed_filters;
    CREATE TABLE feed_filters (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      sealed TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS bookmark_collections (
      owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      id TEXT NOT NULL,
      name TEXT NOT NULL,
      name_key TEXT NOT NULL,
      PRIMARY KEY(owner_id,id),
      UNIQUE(owner_id,name_key)
    );
    ALTER TABLE bookmark_collections ADD COLUMN sealed TEXT;
  `],
  [8, 'verification_authority', `
    CREATE TABLE IF NOT EXISTS profile_proofs(
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      nonce TEXT, expires INTEGER, verified_until INTEGER
    );
    ALTER TABLE profile_proofs ADD COLUMN challenge_scope TEXT;
    ALTER TABLE profile_proofs ADD COLUMN verified_scope TEXT;
    ALTER TABLE profile_proofs ADD COLUMN age_consent INTEGER NOT NULL DEFAULT 0;
  `],
  [9, 'encrypted_direct_messages', `
    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY, sender_id TEXT NOT NULL, receiver_id TEXT NOT NULL,
      text TEXT NOT NULL, created_at TEXT NOT NULL, read_at TEXT,
      FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (receiver_id) REFERENCES users(id) ON DELETE CASCADE
    );
    ALTER TABLE messages ADD COLUMN body_sealed TEXT;
    CREATE INDEX pending_message_bodies ON messages(id) WHERE text<>'' AND body_sealed IS NULL;
  `],
  [10, 'encrypted_space_content', `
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
    ALTER TABLE space_entries ADD COLUMN content_sealed TEXT;
    CREATE INDEX pending_space_content ON space_entries(id)
      WHERE kind IN ('message','task','poll','premium') AND content_sealed IS NULL;
    CREATE TRIGGER encrypt_space_insert BEFORE INSERT ON space_entries
    WHEN NEW.kind IN ('message','task','poll','premium')
      AND (NEW.content_sealed IS NULL OR NEW.body<>'' OR NEW.options IS NOT NULL)
    BEGIN SELECT RAISE(ABORT,'Use o campo protegido do espaço.'); END;
    CREATE TRIGGER encrypt_space_update BEFORE UPDATE OF kind,body,options,content_sealed ON space_entries
    WHEN NEW.kind IN ('message','task','poll','premium')
      AND (NEW.content_sealed IS NULL OR NEW.body<>'' OR NEW.options IS NOT NULL)
    BEGIN SELECT RAISE(ABORT,'Use o campo protegido do espaço.'); END;
  `],
  [11,"profile-card-fields",`
    CREATE TABLE IF NOT EXISTS profile_cards (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL, description TEXT NOT NULL,
      theme TEXT NOT NULL, links TEXT NOT NULL,
      published INTEGER NOT NULL DEFAULT 0 CHECK(published IN (0,1))
    );
    ALTER TABLE profile_cards ADD COLUMN sealed TEXT;
    CREATE INDEX pending_card_fields ON profile_cards(user_id) WHERE sealed IS NULL;
    CREATE TRIGGER encrypt_card_insert BEFORE INSERT ON profile_cards
    WHEN NEW.sealed IS NULL OR length(NEW.sealed)=0 OR NEW.title<>'' OR NEW.description<>'' OR NEW.theme<>'' OR NEW.links<>'[]'
    BEGIN SELECT RAISE(ABORT,'Use o campo protegido do cartão.'); END;
    CREATE TRIGGER encrypt_card_update BEFORE UPDATE OF title,description,theme,links,sealed ON profile_cards
    WHEN NEW.sealed IS NULL OR length(NEW.sealed)=0 OR NEW.title<>'' OR NEW.description<>'' OR NEW.theme<>'' OR NEW.links<>'[]'
    BEGIN SELECT RAISE(ABORT,'Use o campo protegido do cartão.'); END;
  `],
  [12,"profile-resume-fields",`
    CREATE TABLE IF NOT EXISTS profile_identity (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      resume TEXT NOT NULL, policy TEXT NOT NULL
    );
    ALTER TABLE profile_identity ADD COLUMN sealed TEXT;
    CREATE INDEX pending_resume_fields ON profile_identity(user_id) WHERE sealed IS NULL;
    CREATE TRIGGER encrypt_resume_insert BEFORE INSERT ON profile_identity
    WHEN NEW.sealed IS NULL OR length(NEW.sealed)=0 OR NEW.resume<>'{}'
    BEGIN SELECT RAISE(ABORT,'Use o campo protegido do perfil.'); END;
    CREATE TRIGGER encrypt_resume_update BEFORE UPDATE OF resume,sealed ON profile_identity
    WHEN NEW.sealed IS NULL OR length(NEW.sealed)=0 OR NEW.resume<>'{}'
    BEGIN SELECT RAISE(ABORT,'Use o campo protegido do perfil.'); END;
  `],
  [13,"moderation-fields",`
    CREATE TABLE IF NOT EXISTS moderation_log (
      id TEXT PRIMARY KEY, actor_id TEXT NOT NULL, target_id TEXT, post_id TEXT,
      action TEXT NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL
    );
    ALTER TABLE moderation_log ADD COLUMN sealed TEXT;
    CREATE INDEX pending_moderation_fields ON moderation_log(id) WHERE sealed IS NULL;
    CREATE TRIGGER protect_moderation_insert BEFORE INSERT ON moderation_log
    WHEN NEW.sealed IS NULL OR length(NEW.sealed)=0 OR NEW.reason<>''
    BEGIN SELECT RAISE(ABORT,'Use o motivo protegido.'); END;
    CREATE TRIGGER protect_moderation_update BEFORE UPDATE OF reason,sealed ON moderation_log
    WHEN NEW.sealed IS NULL OR length(NEW.sealed)=0 OR NEW.reason<>''
    BEGIN SELECT RAISE(ABORT,'Use o motivo protegido.'); END;
    CREATE TABLE penalty_fields (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, sealed TEXT NOT NULL CHECK(length(sealed)>0)
    );
  `]
];

export function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied INTEGER NOT NULL)');
  db.transaction(() => {
    for (const [version,name,sql] of migrations) {
      if (db.prepare('SELECT 1 FROM schema_migrations WHERE version=?').get(version)) continue;
      db.exec(sql);
      if (version===13 && db.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name='penalty_reason'").get())
        db.exec("CREATE INDEX pending_penalty_fields ON users(id) WHERE penalty_reason<>''");
      db.prepare('INSERT INTO schema_migrations VALUES(?,?,?)').run(version,name,Date.now());
    }
    if (db.prepare('SELECT max(version) v FROM schema_migrations').get().v > migrations.at(-1)[0])
      throw new Error('Versão de banco mais recente que este servidor.');
  }).immediate();
}
