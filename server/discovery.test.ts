import { expect, test } from "bun:test";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32 } from "node:zlib";
import sharp from "sharp";
import { openLibrary } from "./library";
import { readGalleryLocation, galleryHref } from "../shared/gallery-route";
import { advanced } from "../shared/search";

function field(key: string, raw: string) {
  const data = Buffer.from("tEXt" + key + "\0" + raw);
  const header = Buffer.alloc(4),
    footer = Buffer.alloc(4);
  header.writeUInt32BE(data.length - 4);
  footer.writeUInt32BE(crc32(data));
  return Buffer.concat([header, data, footer]);
}

test("reopening a smart collection evaluates current metadata and analytics use the same results", async () => {
  const dir = await mkdtemp(join(tmpdir(), "iw-discovery-"));
  const root = join(dir, "media"),
    storage = join(dir, "data");
  try {
    await mkdir(join(root, "work"), { recursive: true });
    const png = await sharp({ create: { width: 20, height: 32, channels: 3, background: "green" } })
      .png()
      .toBuffer();
    const workflow = '{ "nodes": [{}], "name": "Demo" }\n';
    const seed = "12345678901234567890";
    const graph = JSON.stringify({
      "1": { class_type: "CLIPTextEncode", inputs: { text: "Pine valley" } },
      "2": { class_type: "KSampler", inputs: { seed, steps: 28, positive: ["1", 0] } },
      "3": { class_type: "SaveImage", inputs: { images: ["2", 0] } },
    });
    const bytes = Buffer.concat([
      png.subarray(0, 33),
      field("prompt", graph),
      field("workflow", workflow),
      png.subarray(33),
    ]);
    const write = (path: string) => Bun.write(join(root, "work", path), bytes);
    await write("a_%.png");
    const lib = await openLibrary(root, storage);
    async function wait() {
      for (let i = 0; i < 100; i++) {
        if (!(await lib.indexStatus()).running) return;
        await Bun.sleep(10);
      }
      throw new Error("index timeout");
    }
    await wait();
    const filters = advanced('filename:"_%" orientation:portrait seed:' + seed + " steps:>=28", {
      prompt: "",
      facets: {},
    });
    const href = galleryHref({ folder: "work", view: "wall", filters });
    const page = await lib.browse("work", "wall", null, false, filters);
    expect(page.total).toBe(1);
    const api = (action: string, data = {}) =>
      lib.workspace({ action, libraryId: page.libraryId, ...data });
    await api("saveSearch", { name: "Study", smart: true, href });
    await api("savePrompt", {
      title: "夏",
      item: page.items[0],
      positive: -1,
      negative: -1,
      textInputs: -1,
      pass: -1,
      copy: true,
    });
    await write("b_%.png");
    await write("other.png");
    await lib.browse("work", "wall", null, true, filters);
    await wait();
    const [saved] = (await api("searches")) as { href: string }[];
    const loc = readGalleryLocation(new URL(saved.href, "http://localhost"));
    expect((await lib.browse(loc.folder, loc.view, null, false, loc.filters)).total).toBe(2);
    const summary = (await api("analytics", { href })) as {
      coverage: { total: number };
      sections: { name: string; rows: { label: string; amount: number }[] }[];
    };
    expect(summary.coverage.total).toBe(2);
    for (const section of summary.sections)
      for (const row of section.rows) {
        const scoped = { ...loc.filters, bucket: [section.name + " · " + row.label] };
        expect((await lib.browse("work", "wall", null, false, scoped)).total).toBe(row.amount);
      }
    await Bun.write(join(root, "work", "a_%.png"), png);
    await lib.browse("work", "wall", null, true, filters);
    await wait();
    const [entry] = (await api("listPrompts")) as { id: string; item: unknown }[];
    expect(entry.item).toBeNull();
    const snapshot = await api("readPrompt", { key: entry.id });
    expect(snapshot).toMatchObject({ workflow });
    expect(JSON.stringify(snapshot)).toContain(seed);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("duplicate detection separates exact and visual results and persists dismissals", async () => {
  const dir = await mkdtemp(join(tmpdir(), "iw-duplicates-"));
  const root = join(dir, "media"),
    data = join(dir, "data");
  try {
    await mkdir(root);
    const image = sharp({ create: { width: 24, height: 24, channels: 3, background: "teal" } });
    const png = await image.png().toBuffer();
    for (const path of ["a.png", "b.png"]) await Bun.write(join(root, path), png);
    await image.jpeg().toFile(join(root, "other.jpg"));
    const lib = await openLibrary(root, data);
    const { libraryId } = await lib.browse("", "wall", null, false, { facets: {}, prompt: "" });
    const api = (command: string, pair?: string) =>
      lib.workspace({ libraryId, action: "duplicates", command, pair }) as Promise<{
        progress: { running: boolean };
        matches: { type: string; pair: string }[];
      }>;
    await api("start");
    for (let i = 0; i < 100 && (await api("status")).progress.running; i++) await Bun.sleep(10);
    const { matches } = await api("");
    expect(matches.map((m) => m.type).sort()).toEqual(["Exact copy", "Possible match"]);
    await api("dismiss", matches[0].pair);
    while ((await lib.indexStatus()).running) await Bun.sleep(10);
    const again = await openLibrary(root, data);
    expect(await again.workspace({ libraryId, action: "duplicates" })).toMatchObject({ total: 1 });
    while ((await again.indexStatus()).running) await Bun.sleep(10);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
