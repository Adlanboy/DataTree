import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { migrateFeed } from "../src/feed-schema.js";

const root = mkdtempSync(join(tmpdir(), "datatree-feed-"));
process.env.DATA_DIR = join(root, "data");
process.env.UPLOAD_DIR = join(root, "uploads");
process.env.SEED_DEMO = "false";
let server, db, base, owner, friend, other;
async function call(session, route, method = "GET", body, status = 200) {
  const response = await fetch(base + route, {
    method, headers: {
      ...(session ? { authorization: "Bearer " + session.token } : {}),
      ...(body ? { "content-type": "application/json" } : {}),
    }, body: JSON.stringify(body),
  });
  const data = await response.text();
  assert.equal(response.status, status, `${method} ${route}: ${response.status}`);
  return data && JSON.parse(data);
}
const signup = (username) => call(null, "/auth/register", "POST", {
  name: username, username, email: username + "@example.org", password: randomUUID(),
}, 201);
const publish = (body) => call(owner, "/posts", "POST", body, 201);
const includes = (rows, post) => rows.some(({ id }) => post.id === id);

before(async () => {
  const service = await import("../src/server.js");
  db = service.db;
  server = service.app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = "http://127.0.0.1:" + server.address().port + "/api";
  owner = await signup("feedowner");
  friend = await signup("feedfriend");
  other = await signup("feedother");
  for (const [from, to] of [[owner, friend], [friend, owner]])
    await call(from, "/users/" + to.user.id + "/follow", "POST");
});
after(async () => {
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  db?.close();
  rmSync(root, { recursive: true, force: true });
});

test("mutual audience, close list, mentions, search, interests, blocks and quotes all recheck access", async () => {
  await call(other, "/feed/friends", "PUT", { username: owner.user.username }, 400);
  await call(owner, "/feed/friends", "PUT", { username: "@feedfriend" });
  const post = await publish({ content: "Conteúdo #Memória @feedfriend @feedother", audience: "close", place: "Recife" });
  const route = "/posts/" + post.id;
  assert.equal((await call(friend, route)).place, "Recife");
  await call(other, route, "GET", undefined, 404);
  await call(other, route + "/comments", "GET", undefined, 404);
  await call(other, route + "/like", "POST", undefined, 404);
  await call(other, route + "/report", "POST", { category: "spam" }, 404);
  await call(other, route + "/view", "PUT", undefined, 404);
  assert.ok((await call(friend, "/notifications")).some((row) => row.target?.id === post.id));
  assert.ok(!(await call(other, "/notifications")).some((row) => row.target?.id === post.id));
  const prefs = await call(friend, "/feed/preferences");
  assert.deepEqual(prefs.trending, [{ topic: "memória", count: 1 }]);
  assert.deepEqual(prefs.friends, []);
  assert.deepEqual((await call(other, "/feed/preferences")).trending, []);
  await call(friend, "/feed/interests", "PUT", { topics: ["#MEMÓRIA"] }, 204);
  const quote = await call(friend, "/posts", "POST", { content: "Comentário", quoteId: post.id }, 201);
  assert.equal(quote.quote.id, post.id);
  assert.equal((await call(other, "/posts/" + quote.id)).quote, null);
  await call(friend, route + "/bookmark", "PUT");
  for (const path of ["/feed", "/feed?scope=interests", "/feed?scope=%23memória", "/users/feedowner/posts"]) {
    assert.ok(includes(await call(friend, path), post));
    assert.ok(!includes(await call(other, path), post));
  }
  await call(friend, "/messages/blocks/" + owner.user.id, "PUT");
  await call(friend, route, "GET", undefined, 404);
  assert.ok(!includes(await call(friend, "/feed"), post));
  await call(friend, "/messages/blocks/" + owner.user.id, "DELETE");
  await call(owner, "/feed/friends/" + friend.user.id, "DELETE", undefined, 204);
  await call(friend, route, "GET", undefined, 404);
  assert.deepEqual((await call(friend, "/bookmarks")).posts, []);
  assert.deepEqual((await call(friend, "/search?q=Memória")).posts, []);
  assert.equal((await call(friend, "/posts/" + quote.id)).quote, null);
  const mutual = await publish({ content: "Amizade", audience: "friends" });
  await call(friend, "/posts/" + mutual.id);
  await call(other, "/posts/" + mutual.id, "GET", undefined, 404);
});

test("24-hour stories, archive, highlights and scheduled release use the server clock", async () => {
  const story = await publish({ story: true, content: "Resumo diário" });
  assert.equal(Date.parse(story.storyUntil) - Date.parse(story.createdAt), 86400000);
  const route = "/posts/" + story.id;
  assert.ok(!includes(await call(friend, "/feed"), story));
  assert.ok(includes(await call(friend, "/feed?scope=stories"), story));
  db.prepare("UPDATE posts SET story_until=? WHERE id=?").run("2020-01-01T00:00:00.000Z", story.id);
  await call(friend, route, "GET", undefined, 404);
  assert.ok(includes(await call(owner, "/feed?scope=archive"), story));
  await call(owner, route + "/highlight", "PUT", { enabled: true });
  assert.ok(includes(await call(friend, "/users/feedowner/posts"), story));
  assert.ok(includes(await call(friend, "/feed?scope=highlights"), story));
  await call(owner, route + "/highlight", "PUT", { enabled: false });
  await call(friend, route, "GET", undefined, 404);
  const future = await publish({ content: "#Programação", publishAt: new Date(Date.now() + 60000).toISOString() });
  assert.ok(includes(await call(owner, "/feed?scope=scheduled"), future));
  assert.ok(!includes(await call(owner, "/feed"), future));
  await call(friend, "/posts/" + future.id, "GET", undefined, 404);
  assert.deepEqual((await call(friend, "/search?q=programacao")).posts, []);
  db.prepare("UPDATE posts SET publish_at=? WHERE id=?").run("2020-01-01T00:00:00.000Z", future.id);
  assert.ok(includes(await call(friend, "/feed"), future));
  await call(owner, "/posts", "POST", { content: "Inválido", publishAt: "amanhã" }, 400);
});

test("poll updates are idempotent, visits private, reach aggregated, hidden posts reversible", async () => {
  const post = await publish({ content: "Qual?", poll: ["A","B"], sensitive: true });
  const route = "/posts/" + post.id;
  assert.equal((await call(friend, route)).sensitive, true);
  await call(owner, "/posts", "POST", { content: "Inválida", poll: ["A", "a"] }, 400);
  await call(other, route + "/vote", "PUT", { position: 2 }, 400);
  await Promise.all([0,1,1].map((position) => call(friend, route + "/vote", "PUT", { position })));
  const options = (await call(friend, route)).poll;
  assert.equal(options.reduce((sum, choice) => sum + choice.votes, 0), 1);
  assert.equal(options.filter((choice) => choice.selected).length, 1);
  for (const session of [friend, friend, owner]) await call(session, route + "/view", "PUT", undefined, 204);
  assert.equal((await call(owner, route)).reach, 1);
  assert.equal((await call(other, route)).reach, undefined);
  assert.ok(includes(await call(friend, "/feed?scope=history"), post));
  assert.ok(!includes(await call(other, "/feed?scope=history"), post));
  await call(friend, "/me/post-history", "DELETE", undefined, 204);
  assert.ok(!includes(await call(friend, "/feed?scope=history"), post));
  await call(friend, route + "/hidden", "PUT", undefined, 204);
  assert.ok(!includes(await call(friend, "/feed"), post));
  assert.ok(includes(await call(other, "/feed"), post));
  assert.ok(includes(await call(friend, "/feed?scope=hidden"), post));
  await call(friend, route + "/hidden", "DELETE", undefined, 204);
  assert.ok(includes(await call(friend, "/feed"), post));
});

test("only accepted collaborators may edit until revocation, topics update atomically", async () => {
  const post = await publish({ content: "#Original" });
  const route = "/posts/" + post.id;
  await call(owner, route + "/collaboration", "PUT", { username: friend.user.username });
  const edit = { editVersion: 0, content: "#Edição" };
  await call(friend, route, "PATCH", edit, 404);
  await call(other, route + "/collaboration", "PUT", { accept: true }, 400);
  await call(friend, route + "/collaboration", "PUT", { accept: true });
  await call(friend, route, "PATCH", edit);
  await call(owner, route, "PATCH", edit, 409);
  assert.ok(!includes(await call(other, "/feed?scope=%23original"), post));
  assert.ok(includes(await call(other, "/feed?scope=%23edição"), post));
  await call(owner, route + "/collaboration", "DELETE", undefined, 204);
  await call(friend, route, "PATCH", { ...edit, editVersion: 1 }, 404);
});

test("carousel, drafts and GIF comments honor file visibility and failed writes roll back", async () => {
  function image(user, visibility) {
    const id = randomUUID();
    db.prepare(`INSERT INTO files (id,owner_id,original_name,stored_name,mime_type,visibility,created_at)
      VALUES (?,?,?,?,'image/gif',?,?)`).run(id, user.user.id, "image.gif", id, visibility, new Date().toISOString());
    return id;
  }
  const cover = image(owner, "public"), hidden = image(owner, "private"), second = image(owner, "public"), gif = image(friend, "public");
  const options = { images: [{ id: hidden, alt: "Privada" }, { id: second, alt: "Segunda" }] };
  const draft = (await call(owner, "/me/post-draft", "PUT", { content: "Fotos", revision: null, options, fileId: cover })).draft;
  assert.deepEqual(draft.options, options);
  const body = { content: "Fotos", fileId: cover, imageAlt: "Capa", draftRevision: draft.revision };
  await call(owner, "/posts", "POST", { ...body, images: [{ id: gif }] }, 400);
  assert.equal((await call(owner, "/me/post-draft")).draft.revision, draft.revision);
  const post = await publish({ ...body, ...options });
  const route = "/posts/" + post.id;
  assert.equal(post.images.length, 2);
  assert.deepEqual((await call(friend, route)).images.map((item) => item.alt), ["Segunda"]);
  const comments = route + "/comments";
  await call(friend, comments, "POST", { text: "Minha foto", fileId: second }, 400);
  const row = await call(friend, comments, "POST", { text: "Meu GIF", fileId: gif }, 201);
  const action = comments + "/" + row.id;
  await call(friend, action + "/pin", "PUT", undefined, 400);
  await call(owner, action + "/pin", "PUT", undefined, 204);
  await call(other, action + "/like", "PUT", undefined, 204);
  await call(other, action + "/like", "PUT", undefined, 204);
  const [saved] = await call(other, comments);
  assert.ok(saved.liked && saved.pinned && saved.file.id === gif);
  assert.equal(saved.likes, 1);
  db.prepare("UPDATE files SET visibility='private' WHERE id=?").run(gif);
  assert.equal((await call(owner, comments))[0].file, null);
  migrateFeed(db);
  assert.equal((await call(owner, comments)).length, 1);
  assert.deepEqual(db.pragma("foreign_key_check"), []);
});

test("personal filters and restrictions affect timelines, comment counts, reports, notifications and data export", async () => {
  await call(friend, "/me/feed-filters", "PUT", { terms: [""] }, 400);
  const filters = await call(friend, "/me/feed-filters", "PUT", { terms: ["má palavra", "#ofensa", "Ma Palavra"] });
  assert.deepEqual(filters.terms, ["#ofensa", "ma palavra"]);
  assert.deepEqual((await call(friend, "/me/feed-filters")).terms, filters.terms);
  assert.deepEqual((await call(friend, "/me/export")).feedFilters, filters.terms.map(term => ({ term })));
  assert.ok(!JSON.stringify(db.prepare("SELECT * FROM feed_filters").all()).includes("#ofensa"));
  const wordPost = await publish({ content: "No feed #OFENSA" });
  await call(friend, "/posts/" + wordPost.id, "GET", undefined, 404);
  assert.ok(!includes(await call(friend, "/feed"), wordPost));
  assert.ok(!includes((await call(friend, "/search?q=ofensa")).posts, wordPost));
  assert.ok(includes(await call(other, "/feed"), wordPost));
  const post = await publish({ content: "Olá" });
  const route = "/posts/" + post.id;
  const comments = route + "/comments";
  await call(owner, comments, "POST", { text: "MA PALAVRA" }, 201);
  assert.equal((await call(friend, route)).comments, 0);
  await call(owner, "/me/feed-restrictions", "PUT", { username: owner.user.username }, 400);
  await call(owner, "/me/feed-restrictions", "PUT", { username: friend.user.username });
  const row = await call(friend, comments, "POST", { text: "Não aparecerá" }, 201);
  await call(friend, route + "/like", "POST");
  assert.ok(!(await call(owner, "/notifications")).some((item) => item.target?.id === post.id));
  assert.ok(includes(await call(friend, comments), row));
  assert.ok(!includes(await call(other, comments), row));
  await call(other, comments + "/" + row.id + "/report", "POST", { category: "spam" }, 404);
  await call(other, comments + "/" + row.id + "/like", "PUT", undefined, 404);
  assert.equal((await call(owner, route)).comments, 1);
  assert.equal((await call(owner, "/me/export")).restrictedProfiles[0].accountId, friend.user.id);
  assert.deepEqual((await call(other, "/me/export")).feedFilters, []);
  assert.deepEqual((await call(other, "/me/feed-filters")).restricted, []);
  await call(owner, "/me/feed-restrictions/" + friend.user.id, "DELETE");
  assert.ok(includes(await call(other, comments), row));
  await call(friend, "/me/feed-filters", "PUT", { terms: [] });
  assert.equal((await call(friend, route)).comments, 2);
});

test("painel do autor separa agendamentos e conta só visitantes distintos com histórico ativo",async()=>{
  const author=await signup("autorpainel");
  const publish=async body=>call(author,"/posts","POST",body,201);
  const posts=[await publish({content:"Fotografia I"}),await publish({content:"Fotografia II"})];
  await publish({content:"A publicar",publishAt:new Date(Date.now()+86400000).toISOString()});
  const metrics=async()=> (await call(author,"/spaces/account")).stats;
  for(const post of posts)
    for(const visitor of [author,friend,other]) await call(visitor,"/posts/"+post.id+"/view","PUT",undefined,204);
  const stats=await metrics();
  assert.equal(stats.posts,2);
  assert.equal(stats.scheduled,1);
  assert.equal(stats.reach,2);
  assert.ok(!JSON.stringify(stats).includes(other.user.id));
  await call(other,"/me/post-history","DELETE",undefined,204);
  assert.equal((await metrics()).reach,1);
  db.prepare("UPDATE posts SET removed_at=? WHERE author_id=?").run(new Date().toISOString(),author.user.id);
  assert.equal((await metrics()).reach,0);
});
