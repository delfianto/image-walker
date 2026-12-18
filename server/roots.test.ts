import { test, expect } from "bun:test";
import { mkdtemp, mkdir, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registry } from "./roots";

test("library IDs, cursors, favorites and offline scans stay isolated across reconfiguration", async () => {
  const dir = await mkdtemp(join(tmpdir(), "iw-roots-"));
  const primary = join(dir, "main"),
    secondary = join(dir, "other"),
    data = join(dir, "data");
  const extra = JSON.stringify([
    { key: "two", name: "Second", path: secondary },
    { key: "off", name: "Absent", path: join(dir, "absent") },
  ]);
  const filters = { prompt: "", facets: {} };
  try {
    for (const root of [primary, secondary]) {
      await mkdir(root);
      for (let i = 0; i < 61; i++) {
        const file = join(root, i + ".jpg");
        await Bun.write(file, "same");
        await utimes(file, 10, 10);
      }
    }
    await expect(
      registry(
        primary,
        data,
        JSON.stringify([{ name: "Nested", key: "nested", path: join(primary, "nested") }]),
      ),
    ).rejects.toThrow();
    const apps = await registry(primary, data, extra);
    const a = await apps.get("main"),
      b = await apps.get("two");
    const first = await a.browse("", "wall", null, false, filters);
    const second = await b.browse("", "wall", null, false, filters);
    expect(first.libraryId).not.toBe(second.libraryId);
    await expect(b.browse("", "wall", first.next, false, filters)).rejects.toThrow();
    await expect((await apps.get("off")).browse("", "wall", null, true, filters)).rejects.toThrow();
    const change = { libraryId: second.libraryId, items: [second.items[0]], favorite: true };
    await expect(a.setFavorites(change)).rejects.toThrow();
    await b.setFavorites(change);
    expect((await a.browse("", "wall", null, false, { ...filters, favorite: true })).total).toBe(0);
    for (const app of [a, b]) while ((await app.indexStatus()).running) await Bun.sleep(10);
    const single = await registry(primary, data);
    expect(() => single.get("two")).toThrow();
    const again = await (await registry(primary, data, extra)).get("two");
    expect(
      (await again.browse("", "wall", null, false, { ...filters, favorite: true })).total,
    ).toBe(1);
    while ((await again.indexStatus()).running) await Bun.sleep(10);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
