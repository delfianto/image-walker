import { expect, test } from "bun:test";
import { symlink, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GenerationDetails } from "../shared/library";
import {
  enrichGeneration,
  inventory,
  localModelCatalog,
  readLocalSafetensorsHeader,
  resolveModelPreviewFile,
} from "./models";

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

test("catalog parses rich sidecars, Hugging Face links, previews, renamed files and safetensors headers", async () => {
  const work = await mkdtemp(join(tmpdir(), "iw-catalog-"));
  const root = join(work, "models");
  try {
    await mkdir(join(root, "loras", "krea2"), { recursive: true });
    const headerJson = Buffer.from(
      JSON.stringify({
        __metadata__: {
          "modelspec.architecture": "krea2/lora",
          "modelspec.resolution": "1024x1024",
          ss_network_dim: "32",
          ss_network_alpha: "16",
          software: '{"name":"ai-toolkit","version":"0.10.17"}',
          ss_tag_frequency: '{"1_set":{"zy_cinematic":42,"dramatic_lighting":19}}',
        },
      }),
    );
    const lengthBuf = Buffer.alloc(8);
    lengthBuf.writeBigUInt64LE(BigInt(headerJson.byteLength), 0);
    await writeFile(
      join(root, "loras", "krea2", "cinematic.safetensors"),
      Buffer.concat([lengthBuf, headerJson, Buffer.alloc(16)]),
    );
    await writeFile(join(root, "loras", "krea2", "cinematic.preview.png"), "png-bytes");
    await writeFile(
      join(root, "loras", "krea2", "cinematic.metadata.json"),
      JSON.stringify({
        display_name: "Cinematic Shot",
        display_version: "v2.0",
        base_model: "krea2",
        repo_id: "studio/cinematic-krea2",
        provider: "huggingface",
        trained_words: ["zy_cinematic"],
        original_filename: "zy_Old_Name_K2.safetensors",
        sha256: "1fdd66058bb285256a9848929879022583c904c5dc6d4eac95afc1c4946124ec",
      }),
    );

    const catalog = await localModelCatalog([root], true);
    expect(catalog.entries).toHaveLength(1);
    expect(catalog.entries[0]).toMatchObject({
      kind: "LoRA",
      comfyFolder: "loras",
      relativeFile: "krea2/cinematic.safetensors",
      hasPreview: true,
      baseModel: "Krea 2",
      sidecar: {
        name: "Cinematic Shot",
        version: "v2.0",
        url: "https://huggingface.co/studio/cinematic-krea2",
        provider: "huggingface",
        triggers: ["zy_cinematic"],
      },
    });

    const generation = {
      models: [{ kind: "LoRA", name: "zy_Old_Name_K2.safetensors" }],
    } as unknown as GenerationDetails;
    await enrichGeneration(generation, [root]);
    expect(generation.models[0]).toMatchObject({
      linkName: "Cinematic Shot",
      version: "v2.0",
      baseModel: "Krea 2",
      hash: "1FDD66058B",
      url: "https://huggingface.co/studio/cinematic-krea2",
      triggers: ["zy_cinematic"],
    });

    const previewPath = await resolveModelPreviewFile("loras", "krea2/cinematic.safetensors", [
      root,
    ]);
    expect(previewPath).toEndWith("cinematic.preview.png");
    expect(await resolveModelPreviewFile("loras", "../cinematic.safetensors", [root])).toBeNull();

    const header = await readLocalSafetensorsHeader("loras", "krea2/cinematic.safetensors", [root]);
    expect(header).toMatchObject({
      source: "local",
      architecture: "krea2/lora",
      resolution: "1024x1024",
      rank: "32",
      alpha: "16",
      software: "ai-toolkit 0.10.17",
      topTags: [
        { tag: "zy_cinematic", count: 42 },
        { tag: "dramatic_lighting", count: 19 },
      ],
    });
  } finally {
    await rm(work, { recursive: true, force: true });
  }
});
