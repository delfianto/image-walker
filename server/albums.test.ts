import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GenerationDetails } from "../shared/library";
import { albumMetadata, applyAlbum } from "./albums";

test("reads album metadata and adds the album checkpoint to an empty image", async () => {
  const work = await mkdtemp(join(tmpdir(), "image-walker-album-test-"));
  try {
    await writeFile(
      join(work, "metadata.json"),
      JSON.stringify({
        model_id: 6424,
        model_name: "ChilloutMix",
        version_id: 7543,
        version_name: "Chilloutmix",
        base_model: "SD 1.5",
        images: [],
      }),
    );
    const album = await albumMetadata(work);
    const generation = applyAlbum(null, album);
    expect(generation?.source).toBe("Stable Diffusion");
    expect(generation?.models).toEqual([
      {
        kind: "Checkpoint",
        name: "ChilloutMix",
        version: "Chilloutmix",
        url: "https://civitai.com/models/6424?modelVersionId=7543",
        linkName: "ChilloutMix",
      },
    ]);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test("adds the album checkpoint and image hash to partial generation metadata", () => {
  const generation = {
    source: "Stable Diffusion",
    positive: [],
    negative: [],
    textInputs: [],
    models: [],
    passes: [],
    extraSettings: [{ label: "Model hash", value: "8d7898fc1f" }],
    workflow: null,
    apiGraph: null,
  } as GenerationDetails;
  const result = applyAlbum(generation, {
    model: {
      name: "ChilloutMix",
      version: "Chilloutmix",
      url: "https://civitai.com/models/6424?modelVersionId=7543",
    },
  });
  expect(result?.models).toEqual([
    {
      kind: "Checkpoint",
      name: "ChilloutMix",
      version: "Chilloutmix",
      url: "https://civitai.com/models/6424?modelVersionId=7543",
      linkName: "ChilloutMix",
      hash: "8d7898fc1f",
    },
  ]);
});
