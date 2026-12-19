import { mkdir, mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32 } from "node:zlib";
import sharp from "sharp";
import { openLibrary } from "../server/library";

// Keep measurements independent of configured model folders and services.
delete process.env.IMAGE_WALKER_LIBRARY;
delete process.env.IMAGE_WALKER_MODELS;
delete process.env.IMAGE_WALKER_COMFYUI;
process.env.IMAGE_WALKER_CIVITAI_LOOKUP = "0";

const work = await mkdtemp(join(tmpdir(), "walker-bench-"));
const root = join(work, "media");
const filters = { prompt: "", facets: {} };
async function measure(label: string, count: number, run: () => Promise<unknown>) {
  const times: number[] = [];
  for (let i = 0; i < count; i++) {
    const start = performance.now();
    await run();
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  console.log(label, "median ms", times[Math.floor(count / 2)]!.toFixed(3), "n", count);
}
try {
  const base = await sharp({
    create: { width: 16, height: 16, channels: 3, background: "#458296" },
  })
    .png()
    .toBuffer();
  const chunk = Buffer.from(
    "tEXtparameters\0Landscape\nSteps: 20, Sampler: Euler, Seed: 4, Model: Pine",
  );
  const length = Buffer.alloc(4),
    checksum = Buffer.alloc(4);
  length.writeUInt32BE(chunk.length - 4);
  checksum.writeUInt32BE(crc32(chunk));
  const png = process.argv.includes("--metadata")
    ? Buffer.concat([base.subarray(0, 33), length, chunk, checksum, base.subarray(33)])
    : base;
  const tied = process.argv.includes("--tied");
  for (let f = 0; f < 100; f++) {
    const dir = join(root, String(tied ? 0 : f).padStart(3, "0"));
    await mkdir(dir, { recursive: true });
    await Promise.all(
      Array.from({ length: 120 }, async (_, i) => {
        const path = join(dir, f * 120 + i + ".png");
        await writeFile(path, png);
        if (tied) await utimes(path, 100, 100);
      }),
    );
  }
  const lib = await openLibrary(root, join(work, "data"));
  async function idle() {
    while ((await lib.indexStatus()).running) await Bun.sleep(100);
  }
  await measure("First browse", 1, () => lib.browse("", "folders", null, false, filters));
  await idle();
  const status = await lib.indexStatus();
  if (
    status.indexed !== 12000 ||
    status.failed ||
    (process.argv.includes("--metadata") && status.withMetadata !== 12000)
  )
    throw Error("Incomplete metadata index");
  await measure("Unchanged refresh", 5, async () => {
    await lib.browse("", "folders", null, true, filters);
    await idle();
  });
  const reads: number[] = [];
  let refreshing = true;
  const refresh = lib.browse("", "folders", null, true, filters).finally(() => {
    refreshing = false;
  });
  while (refreshing) {
    const start = performance.now();
    const page = await lib.browse("", "wall", null, false, filters);
    if (page.total !== 12000) throw Error("Partial snapshot");
    if (refreshing) reads.push(performance.now() - start);
    await Bun.sleep(1);
  }
  await refresh;
  reads.sort((a, b) => a - b);
  console.log(
    "Wall reads during refresh",
    reads.length,
    "p95 ms",
    reads[Math.floor(reads.length * 0.95)]?.toFixed(3),
  );
  const { libraryId } = await lib.browse("", "wall", null, false, filters);
  await measure("Analytics", 5, () => lib.workspace({ libraryId, action: "analytics" }));
  if (process.argv.includes("--metadata"))
    await measure("Model catalog", 5, () => lib.workspace({ libraryId, action: "modelCatalog" }));
  await measure("Status", 31, () => lib.indexStatus());
  await measure("Folders", 31, () => lib.browse("", "folders", null, false, filters));
  for (const view of ["walk", "wall"] as const) {
    await measure(view + " first", 31, () => lib.browse("", view, null, false, filters));
    await measure(view + " all pages", 3, async () => {
      let cursor: string | null = null;
      let count = 0;
      do {
        const page = await lib.browse("", view, cursor, false, filters);
        count += page.items.length;
        cursor = page.next;
      } while (cursor);
      if (count !== 12000) throw Error("Incorrect result count");
    });
  }
} finally {
  await rm(work, { recursive: true, force: true });
}
