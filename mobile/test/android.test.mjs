import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { config } from "../scripts/config.mjs";
import { nativeLink, saveDocument } from "../../client/src/native-bridge.js";

test("Android bundles local assets and uses a single HTTPS host", () => {
  const settings = config("tree.example.org");
  assert.equal(settings.webDir, "../client/dist");
  assert.deepEqual(settings.server, { hostname: "tree.example.org", androidScheme: "https", cleartext: false });
  assert.equal(settings.android.allowMixedContent, false);
  assert.equal(settings.android.webContentsDebuggingEnabled, false);
  assert.equal(settings.android.loggingBehavior, "none");
  assert.equal(config().server.hostname, "datatree.invalid");
  for (const host of ["example.org/path", "https://example.org", "*.org", "example.org:9000", "example.org@evil.net", "localhost", "127.0.0.1", ""]) {
    assert.throws(() => config(host));
  }
});

test("verified links only open public cards and known social destinations", () => {
  const origin = "https://tree.example.org";
  for (const path of ["/?card=ana", "/?profile=ana.araujo", "/?post=p-01", "/?post=p-01&comment=c_22",
    "/?space=695e5270-0934-4bdc-ab02-b6723cd73f6c"]) {
    assert.equal(nativeLink(origin + path, origin), path);
  }
  for (const url of ["invalid", "http://tree.example.org/?card=ana", "https://evil.org/?post=p",
    "https://a@tree.example.org/?card=ana", origin + "/?access_token=unknown", origin + "/api/files",
    origin + "/?profile=ana&profile=other", origin + "/?post=x&other=y", origin + "/?card=ana#abc",
    origin + "/?post=../test", origin + "/?profile=%3Cscript%3E", origin + "/?space=not-a-uuid"]) {
    assert.equal(nativeLink(url, origin), null);
  }
});

test("document transfer is chunked, ordered and byte-exact", async () => {
  const bytes = randomBytes(300000);
  const written = [];
  let closed = false;
  const documents = {
    async create({ name }) { assert.equal(name, "test.pdf"); },
    async append({ chunk }) { assert.ok(chunk.length <= 21848); written.push(Buffer.from(chunk, "base64")); },
    async finish() { closed = true; },
  };
  await saveDocument(documents, new Response(bytes), "test.pdf");
  assert.equal(closed, true);
  assert.deepEqual(Buffer.concat(written), bytes);
});

test("document transfer cancels without a write and closes a failed stream", async () => {
  let closed = 0;
  const documents = {
    async create() { throw Object.assign(new Error("Canceled"), { code: "CANCEL" }); },
    async append() { throw new Error("No space"); },
    async finish() { closed++; },
  };
  await saveDocument(documents, new Response("test"), "test.txt");
  assert.equal(closed, 0);
  documents.create = async () => {};
  await assert.rejects(saveDocument(documents, new Response("test"), "test.txt"), /No space/);
  assert.equal(closed, 1);
  const controller = new AbortController();
  documents.create = async () => { controller.abort(); };
  await assert.rejects(saveDocument(documents, new Response("test"), "test.txt", controller.signal), { name: "AbortError" });
  assert.equal(closed, 2);
});

test("Gradle wrapper is pinned and Android never requests broad storage or background location", () => {
  const read = (path) => readFileSync(new URL("../android/" + path, import.meta.url));
  assert.equal(createHash("sha256").update(read("gradle/wrapper/gradle-wrapper.jar")).digest("hex"),
    "7d3a4ac4de1c32b59bc6a4eb8ecb8e612ccd0cf1ae1e99f66902da64df296172");
  assert.match(read("gradle/wrapper/gradle-wrapper.properties").toString(), /distributionSha256Sum=[\da-f]{64}/);
  const manifest = read("app/src/main/AndroidManifest.xml").toString();
  assert.doesNotMatch(manifest, /EXTERNAL_STORAGE|BACKGROUND_LOCATION|READ_MEDIA_/);
  assert.match(manifest, /android:usesCleartextTraffic="false"/);
  assert.match(manifest, /android:allowBackup="false"/);
});

test("cancellation stops a stalled Android download and never launches a pre-cancelled picker", { timeout:3000 }, async () => {
  const controller = new AbortController();
  const events = [];
  const documents = {
    async create() { events.push("open"); },
    async append() { events.push("write"); },
    async finish() { events.push("close"); },
  };
  let waiting;
  const reading = new Promise(resolve => { waiting=resolve; });
  const response = new Response(new ReadableStream({
    pull() { waiting(); },
    cancel() { events.push("cancel"); },
  }, { highWaterMark:0 }));
  const transfer = saveDocument(documents,response,"test.pdf",controller.signal);
  await reading;
  controller.abort();
  await assert.rejects(transfer,{ name:"AbortError" });
  assert.equal(response.body.locked,false);
  await assert.rejects(saveDocument(documents,new Response("x"),"test.pdf",controller.signal),{ name:"AbortError" });
  assert.deepEqual(events,["open","cancel","close"]);
});
