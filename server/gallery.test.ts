import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, utimes, symlink } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import sharp from "sharp";
import { openLibrary } from "./library";

test("scoped cursors handle tied timestamps, siblings, covers and concurrent refresh", async () => {
  const work = await mkdtemp(join(tmpdir(), "iw-gallery-"));
  const root = join(work, "root");
  const filters = { prompt: "", facets: {} };
  try {
    const png = await sharp({ create: { width: 12, height: 12, channels: 3, background: "blue" } })
      .png()
      .toBuffer();
    for (const folder of ["a", "a/nested", "a-more", "ab"])
      await mkdir(join(root, folder), { recursive: true });
    const paths = Array.from({ length: 125 }, (_, i) => (i < 65 ? "a/" : "a/nested/") + i + ".png");
    for (const path of [...paths, "ab/extra.png", "a-more/extra.png"]) {
      const file = join(root, path);
      await Bun.write(file, png);
      await utimes(file, 10, 10);
    }
    await symlink(join(root, "ab"), join(root, "a", "link"));
    const lib = await openLibrary(root, join(work, "data"));
    const first = await lib.browse("", "folders", null, false, filters);
    expect(first.folders[0]).toMatchObject({ path: "a", count: 125, cover: { path: "a/0.png" } });
    for (const view of ["walk", "wall", "folders"] as const) {
      const items = [];
      let cursor: string | null = null;
      const expected = paths.filter((p) => view !== "folders" || !p.includes("nested")).sort();
      do {
        const page = await lib.browse("a", view, cursor, false, filters);
        expect(page.total).toBe(expected.length);
        items.push(...page.items);
        cursor = page.next;
      } while (cursor && items.length <= expected.length);
      expect(items.map((item) => item.path)).toEqual(expected);
      expect(first.folders[0].cover?.revision).toBe(items[0].revision);
    }
    while ((await lib.indexStatus()).running) await Bun.sleep(5);
    expect(await lib.indexStatus()).toMatchObject({ total: 127, indexed: 127, failed: 0 });
    const thumbs = await Promise.all(
      [...paths.slice(0, 24), paths[0]].map((path) => lib.thumbnail(path)),
    );
    expect(thumbs.at(-1)).toBe(thumbs[0]);
    await rm(join(root, "a/nested"), { recursive: true });
    const pages = await Promise.all(
      [true, true, false].map((force) => lib.browse("a", "walk", null, force, filters)),
    );
    expect(pages[0].scannedAt).toBe(pages[1].scannedAt);
    expect(pages[2].scannedAt).toBe(first.scannedAt);
    expect(pages[2].total).toBe(125);
    expect(pages[0].total).toBe(65);
    while ((await lib.indexStatus()).running) await Bun.sleep(5);
    expect(await lib.indexStatus()).toMatchObject({ total: 67, indexed: 67 });
    // Fail after folder rollups and deletions have already executed.
    const db = new Database(join(work, "data", "library.sqlite"));
    try {
      db.run(
        "CREATE TRIGGER fail_scan BEFORE INSERT ON media BEGIN SELECT RAISE(ABORT,'rollback scan'); END",
      );
      await rm(join(root, "a/0.png"));
      await Bun.write(join(root, "a/addition.png"), png);
      await expect(lib.browse("a", "walk", null, true, filters)).rejects.toThrow("rollback scan");
      const previous = await lib.browse("", "folders", null, false, filters);
      expect(previous.scannedAt).toBe(pages[0].scannedAt);
      expect(previous.folders[0].cover?.path).toBe("a/0.png");
      db.run("DROP TRIGGER fail_scan");
      const updated = await lib.browse("", "folders", null, true, filters);
      expect(updated.folders[0].cover?.path).toBe("a/addition.png");
      while ((await lib.indexStatus()).running) await Bun.sleep(5);
    } finally {
      db.close();
    }
    await rm(root, { recursive: true });
    await expect(lib.browse("a", "walk", null, true, filters)).rejects.toMatchObject({
      status: 503,
    });
    expect((await lib.browse("a", "walk", null, false, filters)).total).toBe(65);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test("thumbnail sizes share defaults, separate renditions and invalidate on replacement", async () => {
  const work = await mkdtemp(join(tmpdir(), "iw-sizes-"));
  const root = join(work, "media");
  const file = join(root, "sample.png");
  const image = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 3, background: "orange" } })
      .png()
      .toFile(file);
  try {
    await mkdir(root);
    const lib = await openLibrary(root, join(work, "data"));
    const refresh = () => lib.browse("", "wall", null, true, { prompt: "", facets: {} });
    const empty = await refresh();
    await image(640, 320);
    const added = await refresh();
    expect(added.snapshot).not.toBe(empty.snapshot);
    expect((await refresh()).snapshot).toBe(added.snapshot);
    const original = await lib.thumbnail("sample.png");
    expect(await lib.thumbnail("sample.png", 480)).toBe(original);
    for (const size of [160, 240, 320, 480]) {
      const path = await lib.thumbnail("sample.png", size);
      expect(await sharp(path).metadata()).toMatchObject({ width: size, height: size / 2 });
    }
    await expect(lib.thumbnail("sample.png", 241)).rejects.toMatchObject({ status: 400 });
    await image(320, 640);
    expect((await refresh()).snapshot).not.toBe(added.snapshot);
    expect(await lib.thumbnail("sample.png")).not.toBe(original);
    expect(await sharp(await lib.thumbnail("sample.png", 160)).metadata()).toMatchObject({
      width: 80,
      height: 160,
    });
    await rm(file);
    expect((await refresh()).total).toBe(0);
    while ((await lib.indexStatus()).running) await Bun.sleep(5);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});
