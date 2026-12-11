// Run: node --test server/store.test.mjs   (Node 23.6+ strips the .ts types)
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createStore } from "./store.ts";

test("versions, dedupe, grouping and immutable snapshots", async () => {
  const dir = await mkdtemp(join(tmpdir(), "artifacts-"));
  const store = createStore(join(dir, "store"));
  const src = join(dir, "hero.png");
  const agent = { id: "a1", title: "Long session", cwd: "/p", workspaceId: "w1" };
  const save = (extra = {}) => store.save({ path: src, title: "Hero", group: "Landing", note: "", agent, ...extra });

  await writeFile(src, "one");
  const v1 = await save();
  assert.equal(v1.version.n, 1);

  assert.equal((await save()).created, false, "same bytes => no new version");

  await writeFile(src, "two");
  const v2 = await save({ title: " hero ", group: "landing" }); // case/space-insensitive match
  assert.equal(v2.artifact.id, v1.artifact.id);
  assert.equal(v2.version.n, 2);
  assert.equal(await readFile(v1.version.path, "utf8"), "one", "old version is a frozen copy");

  await save({ group: "Logo work" }); // same title, other thread => separate artifact
  await save({ agent: { ...agent, cwd: "/other" } }); // other project => separate artifact
  assert.equal((await store.list()).length, 3);

  await writeFile(src, "three");
  assert.equal((await save({ title: "Renamed", artifactId: v1.artifact.id })).version.n, 3);
  await assert.rejects(save({ artifactId: "nope" }), /No asset/);

  // Concurrent saves must not lose index writes.
  await Promise.all(["a", "b", "c"].map((t) => save({ title: t })));
  assert.equal((await store.list()).length, 6);
});

test("workspace scopes, history search, paged card summaries and workspace ownership", async () => {
  const { browse } = await import("./browse.ts");
  const dir = await mkdtemp(join(tmpdir(), "artifacts-grid-"));
  const store = createStore(join(dir, "store"));
  const path = join(dir, "notes.md");
  await writeFile(path, "first");
  const save = (workspaceId, extra = {}) => store.save({ path, title: "Notes", group: "Drafts", note: "initial concept",
    agent: { id: "agent", title: "Chat", cwd: dir, workspaceId }, ...extra });
  const first = await save("one");
  await writeFile(path, "revised");
  await save("one", { note: "reviewed" });
  const second = await save("two");
  assert.notEqual(first.artifact.id, second.artifact.id);
  const args = { scope: { workspaces: ["one"], directories: [dir] }, query: "concept", filter: "Docs", page: 0 };
  const found = browse(await store.list(), args);
  assert.equal(found.total, 1);
  assert.equal(found.cards[0].latest.n, 2);
  assert.equal(found.cards[0].versions, undefined);
  const legacy = { ...second.artifact, id: "legacy", workspaceId: null };
  assert.equal(browse([legacy], args).total, 1);
  assert.equal(browse([legacy], { ...args, scope: {workspaces: [], directories: []} }).total, 0);
  const images = browse([legacy], { ...args, filter: "Images" });
  assert.equal(images.total, 0);
  assert.deepEqual(images.counts, { All: 1, Images: 0, Videos: 0, Docs: 1, Other: 0 });
  const many = Array.from({ length: 77 }, (_, i) => ({ ...legacy, id: String(i) }));
  const page = browse(many, { ...args, page: 99 });
  assert.equal(page.page, 3);
  assert.equal(page.cards.length, 5);
});

test("media transport reconstructs an immutable file across chunk boundaries", async () => {
  const { mediaChunk } = await import("./previews.ts");
  const { MEDIA_CHUNK, MEDIA_LIMIT } = await import("../shared/artifacts.ts");
  const dir = await mkdtemp(join(tmpdir(), "artifacts-media-"));
  const path = join(dir, "video.mp4");
  const bytes = Buffer.alloc(MEDIA_CHUNK + 17, 19);
  await writeFile(path, bytes);
  const version = { path, size: bytes.length };
  const a = await mediaChunk(version, 0);
  const b = await mediaChunk(version, a.next);
  assert.equal(a.done, false);
  assert.equal(b.done, true);
  assert.deepEqual(Buffer.concat([a,b].map(x => Buffer.from(x.bytes, "base64"))), bytes);
  await assert.rejects(mediaChunk({ ...version, size: MEDIA_LIMIT + 1 }, 0));
});
