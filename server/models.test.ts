import { expect, test } from "bun:test";
import { symlink, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GenerationDetails } from "../shared/library";
import { inventory, enrichGeneration } from "./models";

test("enriches models from ComfyUI metadata sidecars", async () => {
  const work = await mkdtemp(join(tmpdir(), "image-walker-models-test-"));
  try {
    const models = join(work, "models");
    await mkdir(join(models, "diffusion_models"), { recursive: true });
    await mkdir(join(models, "loras", "moss-image"), { recursive: true });
    await writeFile(
      join(models, "diffusion_models", "dirty.metadata.json"),
      JSON.stringify({
        model_name: "Dirty-Moss",
        model_id: 3015644,
        version_id: 3511181,
        sha256: "e8113cc0bba8b8987f5b144efc89b4865d893f57b936d7d7dd6674cc1f902f5e",
        civitai: { modelId: 3015644, id: 3511181 },
      }),
    );
    await writeFile(
      join(models, "loras", "moss-image", "lora.metadata.json"),
      JSON.stringify({
        model_name: "Malfoid (Genderbent Draco Malfoy meme character)",
        model_id: 3021116,
        version_id: 3435645,
        sha256: "a30a3c1becb1819b14c6eec55c7a5ca1d632c97e1b94d41c63ef9dbc9bef91be",
      }),
    );

    const generation = {
      models: [
        { kind: "Checkpoint", name: "dirty" },
        { kind: "LoRA", name: "moss-image/lora", hash: "ACE48BA904" },
      ],
    } as unknown as GenerationDetails;

    await enrichGeneration(generation, [models]);

    expect(generation.models[0]).toMatchObject({
      kind: "Checkpoint",
      name: "dirty",
      hash: "E8113CC0BB",
      url: "https://civitai.com/models/3015644?modelVersionId=3511181",
      linkName: "Dirty-Moss",
    });
    expect(generation.models[1]).toMatchObject({
      kind: "LoRA",
      name: "moss-image/lora",
      hash: "ACE48BA904",
      url: "https://civitai.com/models/3021116?modelVersionId=3435645",
      linkName: "Malfoid (Genderbent Draco Malfoy meme character)",
    });
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});

test("inventory checks model files by sidecar identity and skips symlinks", async () => {
  const work = await mkdtemp(join(tmpdir(), "iw-inventory-"));
  const root = join(work, "models");
  const model = { name: "Oak", hash: "0123456789" };
  try {
    expect((await inventory(model, [root])).status).toBe("Unknown");
    await mkdir(root);
    await writeFile(join(work, "Oak.ckpt"), "fixture");
    await symlink(join(work, "Oak.ckpt"), join(root, "Oak.ckpt"));
    expect((await inventory(model, [root])).status).toBe("Missing");
    await writeFile(join(root, "Other.ckpt"), "fixture");
    await writeFile(
      join(root, "Other.metadata.json"),
      JSON.stringify({ sha256: model.hash, trainedWords: ["ink"] }),
    );
    expect(await inventory(model, [root])).toMatchObject({
      status: "Available",
      file: "Other.ckpt",
      triggers: ["ink"],
    });
    await writeFile(join(root, "Other.metadata.json"), JSON.stringify({ sha256: "fedcba987654" }));
    expect((await inventory(model, [root])).status).toBe("Missing");
    await writeFile(join(root, "Oak.pt"), "fixture");
    expect((await inventory(model, [root])).status).toBe("Possible match");
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});
