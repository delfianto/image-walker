import { expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtemp, mkdir, rename, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32 } from "node:zlib";
import sharp from "sharp";
import type { MediaFilters } from "../shared/library";
import { openLibrary } from "./library";

const empty: MediaFilters = { prompt: "", facets: {} };

function parametersChunk(png: Buffer, parameters: string) {
  const type = Buffer.from("tEXt");
  const value = Buffer.from(`parameters\0${parameters}`);
  const length = Buffer.alloc(4);
  const crc = Buffer.alloc(4);
  length.writeUInt32BE(value.length);
  crc.writeUInt32BE(crc32(Buffer.concat([type, value])));
  return Buffer.concat([png.subarray(0, 33), length, type, value, crc, png.subarray(33)]);
}

test("backfills generation facets and full-text search, then invalidates changed and deleted files", async () => {
  const work = await mkdtemp(join(tmpdir(), "image-walker-index-test-"));
  const media = join(work, "media");
  const data = join(work, "data");
  let db: Database | undefined;
  try {
    await mkdir(join(media, "work", "nested"), { recursive: true });
    await mkdir(join(media, "workshop"), { recursive: true });
    const png = await sharp({
      create: { width: 12, height: 12, channels: 3, background: "#72926e" },
    })
      .png()
      .toBuffer();
    const write = (path: string, positive: string, model: string, lora?: string) =>
      Bun.write(
        join(media, path),
        parametersChunk(
          png,
          `${positive}\nSteps: 20, Sampler: Euler, Seed: 4, Model: ${model}${lora ? `, Lora hashes: "${lora}: aabbcc11"` : ""}`,
        ),
      );
    await Promise.all([
      write("work/a.png", "Mountain valley", "Pine", "Grain"),
      write("work/nested/b.png", "A river in the valley", "Birch", "Grain"),
      write("workshop/c.png", "Mountain valley", "Pine"),
      Bun.write(join(media, "work/plain.png"), png),
    ]);
    await utimes(join(media, "work/a.png"), 100, 100);
    await utimes(join(media, "work/nested/b.png"), 200, 200);
    const library = await openLibrary(media, data);
    async function indexed() {
      for (let attempt = 0; attempt < 100; attempt++) {
        const status = await library.indexStatus();
        if (!status.running) return status;
        await Bun.sleep(10);
      }
      throw new Error("Metadata indexing did not finish");
    }
    expect(await indexed()).toMatchObject({ total: 4, indexed: 4, withMetadata: 3, failed: 0 });
    const page = await library.browse("work", "wall", null, false, empty);
    expect(page.items.find((item) => item.path === "work/a.png")).toMatchObject({
      width: 12,
      height: 12,
      model: "Pine",
    });
    const bucket = [
      "Longest side · Under 768 px",
      "Longest side · 1536 px and up",
      "Sampler · Euler",
    ];
    expect((await library.browse("work", "wall", null, false, { ...empty, bucket })).total).toBe(2);
    const catalog = (await library.workspace({
      action: "modelCatalog",
      libraryId: page.libraryId,
      href: "/folders/work",
    })) as {
      models: { name: string; amount: number; totalAmount: number; cover: { path: string } }[];
    };
    expect(catalog.models.find((m) => m.name === "Pine")).toMatchObject({
      amount: 1,
      totalAmount: 2,
      cover: { path: "work/a.png" },
    });
    await library.setFavorites({
      libraryId: page.libraryId,
      items: page.items.filter((item) => item.path === "work/a.png"),
      favorite: true,
    });
    const favorites = {
      favorite: true,
      prompt: "valley",
      facets: { model: ["Pine"] },
      kind: "image" as const,
    };
    expect((await library.browse("", "wall", null, false, favorites)).total).toBe(1);
    expect(await library.facets("", "model", "", favorites)).toEqual([{ name: "Pine", count: 1 }]);
    const both: MediaFilters = {
      prompt: "vall",
      facets: { model: ["Pine", "Birch"], lora: ["Grain"] },
    };
    expect(
      (await library.browse("work", "folders", null, false, both)).items.map((item) => item.path),
    ).toEqual(["work/a.png", "work/nested/b.png"]);
    expect(
      await library.facets("work", "model", "", {
        ...both,
        facets: { model: ["Pine"], lora: ["Grain"] },
      }),
    ).toEqual([
      { name: "Birch", count: 1 },
      { name: "Pine", count: 1 },
    ]);
    expect((await library.browse("work", "walk", null, false, empty)).total).toBe(3);
    const wall = await library.browse("work", "wall", null, false, both);
    expect(wall.items.map((item) => item.path)).toEqual(["work/nested/b.png", "work/a.png"]);
    expect(wall.folders).toEqual([]);

    db = new Database(join(data, "library.sqlite"), { readonly: true });
    expect(db.query("SELECT count(*) AS total FROM generation_metadata").get()).toEqual({
      total: 4,
    });
    const unchanged = db
      .query("SELECT id, file_version FROM generation_metadata WHERE path = 'work/a.png'")
      .get();
    await library.browse("", "folders", null, true, empty);
    await indexed();
    expect(
      db.query("SELECT id, file_version FROM generation_metadata WHERE path = 'work/a.png'").get(),
    ).toEqual(unchanged);
    await write("work/a.png", "Coast at sunset", "Cedar");
    await rename(join(media, "work/nested/b.png"), join(media, "work/moved.png"));
    await rm(join(media, "workshop/c.png"));
    await library.browse("", "folders", null, true, empty);
    expect(await indexed()).toMatchObject({ total: 3, indexed: 3, withMetadata: 2 });
    expect(
      (await library.browse("", "walk", null, false, both)).items.map((item) => item.path),
    ).toEqual(["work/moved.png"]);
    expect(
      (
        await library.browse("", "walk", null, false, {
          prompt: "sunset",
          facets: { model: ["Cedar"] },
        })
      ).total,
    ).toBe(1);
    expect(await library.facets("", "model", "Pine", empty)).toEqual([]);
    expect(await library.facets("", "model", "ced", empty)).toEqual([{ name: "Cedar", count: 1 }]);
  } finally {
    db?.close();
    await rm(work, { recursive: true, force: true });
  }
});
