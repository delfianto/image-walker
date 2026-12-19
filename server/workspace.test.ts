import { expect, test } from "bun:test";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openLibrary } from "./library";
import type { FolderTreeNode, Group } from "../shared/library";

test("groups and ratings are revision scoped, atomic and independent", async () => {
  const dir = await mkdtemp(join(tmpdir(), "iw-organize-"));
  const root = join(dir, "root"),
    storage = join(dir, "data");
  try {
    await mkdir(join(root, "arena", "1girl"), { recursive: true });
    await Bun.write(join(root, "a.jpg"), "one");
    await Bun.write(join(root, "b.jpg"), "two");
    await Bun.write(join(root, "arena", "1girl", "c.jpg"), "three");
    const lib = await openLibrary(root, storage);
    const empty = { prompt: "", facets: {} };
    const { items, libraryId } = await lib.browse("", "wall", null, false, empty);
    const api = (action: string, data = {}) => lib.workspace({ action, libraryId, ...data });
    const tree = (await api("folderTree")) as FolderTreeNode[];
    expect(tree).toEqual([
      { path: "arena/1girl", name: "1girl", parent: "arena", count: 1 },
      { path: "arena", name: "arena", parent: "", count: 1 },
    ]);
    const topItems = items.filter((item) => !item.folder);
    const groups = async () => (await api("groups")) as Group[];
    for (const name of [" Café ", "More"]) await api("create", { name, kind: "collection" });
    await expect(api("create", { name: "cafe\u0301", kind: "collection" })).rejects.toThrow();
    const ids = (await groups()).map((g) => g.id);
    for (const group of ids) await api("add", { group, items: topItems });
    await api("rate", { items: topItems, stars: 4 });
    await expect(
      api("rate", { items: [topItems[0], { ...topItems[1], revision: "stale" }], stars: 1 }),
    ).rejects.toThrow();
    const filters = { ...empty, collection: ids, rating: ["4"] };
    expect((await lib.browse("", "wall", null, false, filters)).total).toBe(2);
    await api("delete", { group: ids[0] });
    expect((await groups())[0].count).toBe(2);
    while ((await lib.indexStatus()).running) await Bun.sleep(10);
    await Bun.write(join(root, "a.jpg"), "changed");
    const reopened = await openLibrary(root, storage);
    expect((await reopened.browse("", "wall", null, false, filters)).total).toBe(1);
    while ((await reopened.indexStatus()).running) await Bun.sleep(10);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
