export function installAccountExport(app, { db, auth, now, readNotificationPreferences, readProfilePin, readPostDraft,
  readBookmarkCollections, readFeedFilters }) {
  // Explicit projections keep this separate from internal records and admin backups.
  const sections = Object.entries({
    profile: `SELECT id,name,username,email,bio,role AS profession,city,website,
      public_profile AS publicProfile,show_on_map AS showOnMap,latitude,longitude,
      message_policy AS messagePolicy,created_at AS createdAt FROM users WHERE id=?`,
    identity: `SELECT resume,policy AS location FROM profile_identity WHERE user_id=?`,
    identityProof: `SELECT verified_until AS verifiedUntil FROM profile_proofs WHERE user_id=?`,
    requestedAccess: `SELECT user_id AS accountId,requested_at AS requestedAt FROM profile_requests WHERE viewer_id=?`,
    approvedViewers: `SELECT viewer_id AS accountId FROM profile_access WHERE user_id=?`,
    profileCard: `SELECT title,description,theme,links,published FROM profile_cards WHERE user_id=?`,
    posts: `SELECT id,content,file_id AS fileId,image_alt AS imageAlt,audience,place,sensitive,publish_at AS publishAt,
      story_until AS storyUntil,highlight,quote_id AS quoteId,created_at AS createdAt,edited_at AS editedAt
      FROM posts WHERE author_id=? ORDER BY created_at,id`,
    files: `SELECT id,original_name AS name,mime_type AS mimeType,size_bytes AS sizeBytes,
      visibility,folder,description,tags,created_at AS createdAt FROM files WHERE owner_id=? ORDER BY created_at,id`,
    fileVersions: `SELECT id,file_id AS fileId,original_name AS name,size_bytes AS sizeBytes,
      created_at AS createdAt FROM file_snapshots WHERE owner_id=? ORDER BY created_at,id`,
    folders: `SELECT name FROM library_folders WHERE owner_id=? ORDER BY name`,
    favoriteFiles: `SELECT d.file_id AS fileId FROM file_details d JOIN files f ON f.id=d.file_id
      WHERE d.favorite=1 AND f.owner_id=?`,
    fileGrants: `SELECT recipient_id AS recipientId,file_id AS fileId,folder,mode FROM file_grants WHERE owner_id=?`,
    trashedFiles: `SELECT json_extract(entry,'$.original_name') AS name, size_bytes AS sizeBytes, deleted_at AS deletedAt
      FROM library_trash WHERE owner_id=?`,
    backupConsent: `SELECT accepted_at AS acceptedAt FROM replica_preferences WHERE owner_id=? AND scope!='restored'`,
    videoCollections: `SELECT title,file_id AS fileId FROM video_collections WHERE viewer_id=? ORDER BY title,rowid`,
    videoHistory: `SELECT file_id AS fileId,position,watched_at AS watchedAt FROM video_history WHERE viewer_id=? ORDER BY watched_at DESC`,
    sentMessages: `SELECT id,receiver_id AS receiverId,
      CASE WHEN deleted_at IS NULL AND (expires_at IS NULL OR expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))
        THEN chat_open_body(id,sender_id,receiver_id,created_at,body_sealed) ELSE '' END AS text,reply_to_id AS replyToId,created_at AS createdAt,
      (SELECT file_id FROM message_attachments WHERE message_id=messages.id) AS attachmentFileId
      FROM messages WHERE sender_id=? ORDER BY created_at,id`,
    comments: `SELECT id,post_id AS postId,parent_id AS parentId,text,created_at AS createdAt,edited_at AS editedAt
      FROM comments WHERE user_id=? AND deleted_at IS NULL ORDER BY created_at,id`,
    likes: `SELECT post_id AS postId,created_at AS createdAt FROM likes WHERE user_id=? ORDER BY created_at,post_id`,
    bookmarks: `SELECT b.post_id AS postId,b.created_at AS createdAt,m.collection_id AS collectionId
      FROM bookmarks b LEFT JOIN bookmark_membership m ON m.owner_id=b.user_id AND m.post_id=b.post_id
      WHERE b.user_id=? ORDER BY b.created_at,b.post_id`,
    following: `SELECT following_id AS accountId,created_at AS createdAt FROM follows WHERE follower_id=? ORDER BY created_at,following_id`,
    postImages: `SELECT i.post_id AS postId,i.file_id AS fileId,i.image_alt AS imageAlt,i.position
      FROM post_images i JOIN posts p ON i.post_id=p.id WHERE p.author_id=? ORDER BY i.post_id,i.position`,
    pollOptions: `SELECT o.post_id AS postId,o.label,o.position FROM poll_options o
      JOIN posts p ON o.post_id=p.id WHERE p.author_id=? ORDER BY o.post_id,o.position`,
    pollVotes: `SELECT post_id AS postId,position FROM poll_votes WHERE user_id=? ORDER BY post_id`,
    postHistory: `SELECT post_id AS postId,viewed_at AS viewedAt FROM post_visits WHERE user_id=? ORDER BY viewed_at,post_id`,
    hiddenPosts: `SELECT post_id AS postId FROM hidden_posts WHERE user_id=? ORDER BY post_id`,
    commentLikes: `SELECT comment_id AS commentId FROM comment_likes WHERE user_id=? ORDER BY comment_id`,
    closeFriends: `SELECT user_id AS accountId FROM close_friends WHERE owner_id=? ORDER BY user_id`,
    feedInterests: `SELECT topic FROM feed_interests WHERE user_id=? ORDER BY topic`,
    restrictedProfiles: `SELECT target_id AS accountId FROM feed_restrictions WHERE owner_id=? ORDER BY target_id`,
    mutedFeedAccounts: `SELECT target_id AS accountId,created_at AS createdAt FROM feed_mutes WHERE owner_id=? ORDER BY created_at,target_id`,
    blockedAccounts: `SELECT blocked_id AS accountId,created_at AS createdAt FROM message_blocks WHERE blocker_id=? ORDER BY created_at,blocked_id`,
    pinnedConversations: `SELECT contact_id AS accountId FROM chat_pins WHERE owner_id=? ORDER BY rowid DESC`,
    mutedConversations: `SELECT contact_id AS accountId FROM chat_notification_mutes WHERE owner_id=? ORDER BY contact_id`,
  }).map(([key, sql]) => [key, db.prepare(sql)]);
  const single = new Set(["identity","identityProof","profile", "profileCard"]);
  const snapshot = db.transaction((id) => {
    const result = { format: "datatree-account-export", version: 1, exportedAt: now() };
    for (const [key, query] of sections) {
      result[key] = single.has(key) ? query.get(id) ?? null : query.all(id);
    }
    result.bookmarkCollections = readBookmarkCollections(id);
    result.feedFilters = readFeedFilters(id).map(term => ({ term }));
    result.postDraft = readPostDraft(id);
    if (result.postDraft) delete result.postDraft.revision;
    result.profile.publicProfile = Boolean(result.profile.publicProfile);
    result.profile.showOnMap = Boolean(result.profile.showOnMap);
    if (result.identity) result.identity = {
      ...JSON.parse(result.identity.resume), location: JSON.parse(result.identity.location),
    };
    if (result.profileCard) {
      result.profileCard.links = JSON.parse(result.profileCard.links);
      result.profileCard.published = Boolean(result.profileCard.published);
    }
    result.pinnedPostId = readProfilePin(id);
    result.notificationPreferences = readNotificationPreferences(id);
    return result;
  });

  app.get("/api/me/export", (_req, res, next) => {
    res.set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
    next();
  }, auth, (req, res) => {
    const result = snapshot(req.user.id);
    // Export is generated on request; there is no stored archive or share link.
    res.attachment(`datatree-dados-${result.exportedAt.slice(0, 10)}.json`)
      .send(JSON.stringify(result, null, 2) + "\n");
  });
}
