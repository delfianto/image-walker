import { Database } from "bun:sqlite";
import { test, expect } from "bun:test";
import { mkdtemp, mkdir, rm, rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFavoriteChange } from "./favorites";
import { openLibrary } from "./library";
import { readMediaFilters, writeMediaFilters } from "../shared/library";

test("favorite writes require same-origin JSON and bounded unique paths", async () => {
  const origin = "http://127.0.0.1:4180";
  const request = (paths: string[], from = origin) =>
    readFavoriteChange(
      new Request(origin + "/api/favorites", {
        method: "PUT",
        headers: { origin: from, "Content-Type": "application/json" },
        body: JSON.stringify({
          libraryId: "abc",
          favorite: true,
          items: paths.map((path) => ({ path, revision: "v" })),
        }),
      }),
    );
  expect((await request(["a.jpg"])).favorite).toBe(true);
  await expect(request(["a.jpg"], "https://example.org")).rejects.toMatchObject({ status: 403 });
  for (const paths of [["/a"], ["../a"], ["a", "a"], []])
    await expect(request(paths)).rejects.toMatchObject({ status: 400 });
  await expect(request(Array(101).fill("a"))).rejects.toMatchObject({ status: 413 });
});

test("favorites survive restarts, paginate after filtering and isolate changed files and roots", async () => {
  const dir = await mkdtemp(join(tmpdir(), "iw-stars-"));
  const root = join(dir, "one"),
    other = join(dir, "two"),
    storage = join(dir, "data");
  const filters = readMediaFilters(new URLSearchParams("favorite=1&type=image"));
  const params = new URLSearchParams();
  writeMediaFilters(params, filters);
  expect(readMediaFilters(params)).toEqual(filters);
  try {
    await mkdir(root);
    await mkdir(other);
    for (let i = 0; i < 63; i++) await Bun.write(join(root, i + ".jpg"), "fixture");
    await Bun.write(join(other, "0.jpg"), "fixture");
    const library = await openLibrary(root, storage);
    const all = { ...filters, favorite: false };
    const first = await library.browse("", "wall", null, false, all);
    const last = await library.browse("", "wall", first.next, false, all);
    const items = [...first.items.slice(2), ...last.items];
    const change = { libraryId: first.libraryId, items, favorite: true };
    await expect(
      library.setFavorites({ ...change, items: [items[0], { ...items[1], revision: "stale" }] }),
    ).rejects.toMatchObject({ status: 409 });
    expect((await library.browse("", "wall", null, false, filters)).total).toBe(0);
    await library.setFavorites(change);
    await library.setFavorites(change);
    const page = await library.browse("", "wall", null, false, filters);
    expect(page.total).toBe(61);
    expect((await library.browse("", "wall", page.next, false, filters)).items).toHaveLength(1);
    while ((await library.indexStatus()).running) await Bun.sleep(10);
    await Bun.write(join(root, items[0].path), "replacement");
    await rm(join(root, items[1].path));
    await rename(join(root, items[2].path), join(root, "moved.jpg"));
    await Bun.write(join(root, "new.jpg"), "new");
    expect((await library.browse("", "wall", null, true, filters)).total).toBe(58);
    while ((await library.indexStatus()).running) await Bun.sleep(10);
    for (const [folder, count] of [
      [other, 0],
      [root, 58],
    ] as const) {
      const reopened = await openLibrary(folder, storage);
      expect((await reopened.browse("", "wall", null, false, filters)).total).toBe(count);
      while ((await reopened.indexStatus()).running) await Bun.sleep(10);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a blocked favorites migration leaves existing records intact and can be retried", async () => {
  const dir = await mkdtemp(join(tmpdir(), "iw-upgrade-"));
  const storage = join(dir, "data");
  const root = join(dir, "media");
  await mkdir(root);
  await mkdir(storage);
  const db = new Database(join(storage, "library.sqlite"), { create: true });
  try {
    // A conflicting legacy index forces SQLite to reject CREATE TABLE favorites.
    db.exec(`CREATE TABLE media(path TEXT PRIMARY KEY,name TEXT,folder TEXT,kind TEXT,modified REAL,bytes INTEGER,seen INTEGER,file_version TEXT);
   INSERT INTO media VALUES('one.jpg','one.jpg','','image',1,2,3,'v');
   CREATE INDEX favorites ON media(path)`);
    await expect(openLibrary(root, storage)).rejects.toThrow();
    expect(db.query("PRAGMA user_version").get()).toEqual({ user_version: 0 });
    expect(db.query("SELECT path FROM media").all()).toEqual([{ path: "one.jpg" }]);
    db.exec("DROP INDEX favorites");
    await openLibrary(root, storage);
    expect(db.query("PRAGMA user_version").get()).toEqual({ user_version: 1 });
    expect(db.query("SELECT path FROM media").all()).toEqual([{ path: "one.jpg" }]);
  } finally {
    db.close();
    await rm(dir, { recursive: true, force: true });
  }
});
