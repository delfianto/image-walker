import { expect, test } from "bun:test";
import { type LibraryPage, thumbnailSize } from "../shared/library";
import { pageCache, pageLimit, type Slot } from "./page-cache";

function page(index: number): LibraryPage {
  return {
    libraryId: "test",
    snapshot: 1,
    scannedAt: 1,
    folder: "",
    location: "",
    folders: [],
    total: 24,
    generationIndex: { total: 24, indexed: 24, failed: 0, withMetadata: 0, running: false },
    items: [index * 2, index * 2 + 1].map((i) => ({
      folder: i < 9 ? "a" : "b",
      path: String(i),
      name: String(i),
      kind: "image",
      width: 1,
      height: i + 1,
      revision: "v1",
      favorite: true,
      modified: 1,
      bytes: 1,
    })),
    next: index < 11 ? String(index + 1) : null,
  };
}
function setup(view: "walk" | "wall" = "walk") {
  const slots: Slot[] = [];
  const requests: number[] = [];
  const fetchPage = async (cursor = "0") => {
    requests.push(Number(cursor));
    return page(Number(cursor));
  };
  const store = pageCache(slots, view, page(0), fetchPage);
  function fill() {
    for (let i = 1; i < 12; i++) store.append(page(i), String(i));
  }
  return { store, slots, fill, requests, fetchPage };
}
test("eviction keeps absolute indices and preview records and coalesces backward reads", async () => {
  const { store, slots, fill, requests } = setup();
  await store.show([0], true);
  fill();
  expect(slots).toHaveLength(24);
  expect(slots.filter(Boolean)).toHaveLength(pageLimit * 2);
  expect(slots[0]?.path).toBe("0");
  expect(slots[2]).toBeUndefined();
  expect(store.cache.groups).toEqual([
    { folder: "a", start: 0, count: 9 },
    { folder: "b", start: 9, count: 15 },
  ]);
  await Promise.all([store.show([2, 3]), store.show([2])]);
  expect(requests).toEqual([1]);
  expect(slots[2]?.path).toBe("2");
  expect((await store.range(1, 23)).map((item) => item.path)).toEqual(
    Array.from({ length: 23 }, (_, i) => String(i + 1)),
  );
  expect(slots[0]?.path).toBe("0");
  expect(slots[2]?.path).toBe("2");
  expect(slots.filter(Boolean)).toHaveLength(pageLimit * 2);
});
test("history restores geometry and requests only the target pages", async () => {
  const { store, fill, requests, fetchPage } = setup("wall");
  fill();
  const restored: Slot[] = [];
  const back = pageCache(restored, "wall", page(0), fetchPage, store.cache);
  expect(restored.length).toBe(24);
  expect(back.cache.ratios[20]).toBe(21);
  await back.show([19, 20]);
  expect(requests).toEqual([9, 10]);
  expect(restored[20]?.path).toBe("20");
  await expect(back.range(0, 23, () => true)).rejects.toThrow("Selection changed");
  expect(requests).toHaveLength(2);
});
test("stale responses cannot fill a checkpoint and a failed read can retry", async () => {
  const { store, fill } = setup();
  fill();
  const slots: Slot[] = [];
  let stale = true;
  const back = pageCache(
    slots,
    "walk",
    page(0),
    async () => ({ ...page(1), snapshot: stale ? 2 : 1 }),
    store.cache,
  );
  await expect(back.show([2])).rejects.toThrow("library changed");
  expect(slots[2]).toBeUndefined();
  stale = false;
  await back.show([2]);
  expect(slots[2]?.path).toBe("2");
});
test("filtered removal compacts full pages, partial pages and group boundaries", () => {
  const { store, slots } = setup();
  for (let i = 1; i <= 5; i++) store.append(page(i), String(i));
  expect(store.remove((item) => item.path === "0", 2)).toBe(false);
  expect(store.remove((item) => ["0", "2", "3", "8", "10"].includes(item.path), 5)).toBe(true);
  expect(slots.map((item) => item?.path)).toEqual(["1", "4", "5", "6", "7", "9", "11"]);
  expect(store.cache.groups).toEqual([
    { folder: "a", start: 0, count: 5 },
    { folder: "b", start: 5, count: 2 },
  ]);
  expect(store.cache.pages.map((p) => [p.start, p.count, p.last])).toEqual([
    [0, 1, "1"],
    [1, 2, "5"],
    [3, 2, "7"],
    [5, 1, "9"],
    [6, 1, "11"],
  ]);
});
test("thumbnail buckets round up and cap the long edge", () => {
  expect([130, 160, 161, 240, 241, 321, 1024].map(thumbnailSize)).toEqual([
    160, 160, 240, 240, 320, 480, 480,
  ]);
});

test("rapid jumps skip queued reads outside the latest viewport", async () => {
  const { store, fill } = setup("wall");
  fill();
  const requests: string[] = [];
  const slots: Slot[] = [];
  const ready = Promise.withResolvers<void>();
  const back = pageCache(
    slots,
    "wall",
    page(0),
    async (cursor = "0") => {
      requests.push(cursor);
      await ready.promise;
      return page(Number(cursor));
    },
    store.cache,
  );
  const jumps = Array.from({ length: 11 }, (_, i) => back.show([2 * (i + 1)]));
  expect(requests).toEqual(["1", "2", "3"]);
  ready.resolve();
  await Promise.all(jumps);
  expect(requests).toEqual(["1", "2", "3", "11"]);
  expect(slots[22]?.path).toBe("22");
});
