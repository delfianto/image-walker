import { expect, test } from "bun:test";
import { interpretGeneration } from "./generation";

test("selects the image's save branch and preserves a full 64-bit seed", () => {
  const prompt = `{
    "1": {"class_type":"CheckpointLoaderSimple","inputs":{"ckpt_name":"first.safetensors"}},
    "2": {"class_type":"CLIPTextEncode","inputs":{"text":"Snow over a mountain"}},
    "3": {"class_type":"PrimitiveNode","inputs":{"value":9223372036854775807}},
    "4": {"class_type":"KSampler","inputs":{"model":["1",0],"positive":["2",0],"seed":["3",0],"steps":20}},
    "5": {"class_type":"SaveImage","inputs":{"filename_prefix":"winter","images":["4",0]}},
    "6": {"class_type":"CheckpointLoaderSimple","inputs":{"ckpt_name":"other.safetensors"}},
    "7": {"class_type":"KSampler","inputs":{"model":["6",0],"positive":"Summer"}},
    "8": {"class_type":"SaveImage","inputs":{"filename_prefix":"summer","images":["7",0]}}
  }`;
  const result = interpretGeneration(
    { prompt, workflow: '{"nodes":[{}],"name":"Seasonal study"}' },
    "winter_00001_.png",
  );
  expect(result?.source).toBe("ComfyUI");
  expect(result?.positive).toEqual(["Snow over a mountain"]);
  expect(result?.models.map((model) => model.name)).toEqual(["first.safetensors"]);
  expect(result?.passes[0]?.settings).toContainEqual({
    label: "Seed",
    value: "9223372036854775807",
  });
  expect(result?.workflow).toEqual({ title: "Seasonal study", nodes: 1 });
  expect(result?.multipleOutputs).toBe(false);
  expect(interpretGeneration({ prompt }, "renamed.png")?.multipleOutputs).toBe(true);
});

test("follows modular sampling and LoRA links to generation details", () => {
  const prompt = JSON.stringify({
    "1": { class_type: "UNETLoader", inputs: { unet_name: "flux.gguf" } },
    "2": {
      class_type: "LoraLoaderModelOnly",
      inputs: { model: ["1", 0], lora_name: "grain.safetensors", strength_model: 0.8 },
    },
    "3": {
      class_type: "CFGGuider",
      inputs: { model: ["2", 0], positive: ["4", 0], negative: "soft focus", cfg: 2.5 },
    },
    "4": {
      class_type: "CLIPTextEncodeFlux",
      inputs: { clip_l: "a valley", t5xxl: "Morning mist in a valley" },
    },
    "5": { class_type: "RandomNoise", inputs: { noise_seed: 0 } },
    "6": { class_type: "KSamplerSelect", inputs: { sampler_name: "euler" } },
    "7": { class_type: "Flux2Scheduler", inputs: { steps: 12 } },
    "8": {
      class_type: "SamplerCustomAdvanced",
      inputs: { noise: ["5", 0], guider: ["3", 0], sampler: ["6", 0], sigmas: ["7", 0] },
    },
  });

  const result = interpretGeneration({ prompt }, "test.webp");
  expect(result?.positive).toEqual(["a valley", "Morning mist in a valley"]);
  expect(result?.negative).toEqual(["soft focus"]);
  expect(result?.models).toContainEqual({
    kind: "LoRA",
    name: "grain.safetensors",
    strength: "0.8",
  });
  expect(result?.passes[0]?.settings).toEqual([
    { label: "Seed", value: "0" },
    { label: "Steps", value: "12" },
    { label: "Sampler", value: "euler" },
    { label: "Scheduler", value: "Flux2 Scheduler" },
    { label: "CFG", value: "2.5" },
  ]);
  expect(result?.workflow).toBeNull();
  expect(result?.apiGraph?.nodes).toBe(8);
});

test("turns hash metadata into readable model hashes instead of raw JSON", () => {
  const result = interpretGeneration(
    {
      parameters:
        'A city at dusk\nSteps: 20, Sampler: Euler, Seed: 5, Hashes: {"model":"CACFF0DD25","LORA:moss-image/control/accel-kromoss-opd-priming-8step-dmd":"4F34B6B9D8"}',
    },
    "city.png",
  );
  expect(result?.models).toContainEqual({
    kind: "LoRA",
    name: "moss-image/control/accel-kromoss-opd-priming-8step-dmd",
    strength: undefined,
    hash: "4F34B6B9D8",
  });
  expect(result?.extraSettings).toContainEqual({
    label: "Checkpoint hash",
    value: "CACFF0DD25",
  });
  expect(result?.extraSettings.some((setting) => setting.label === "Hashes")).toBe(false);
});

test("attaches checkpoint and LoRA hashes to their models", () => {
  const result = interpretGeneration(
    {
      parameters:
        'A city at dusk\nSteps: 20, Sampler: Euler, Seed: 5, Model: kromoss, Hashes: {"model":"CACFF0DD25","lora:grain.safetensors":"AABBCCDD","embed:EasyNegative":"11223344"}',
    },
    "city.png",
  );
  expect(result?.models).toContainEqual({
    kind: "Checkpoint",
    name: "kromoss",
    hash: "CACFF0DD25",
  });
  expect(result?.models).toContainEqual({
    kind: "LoRA",
    name: "grain.safetensors",
    strength: undefined,
    hash: "AABBCCDD",
  });
  expect(result?.extraSettings).toContainEqual({
    label: "Embedding hash · EasyNegative",
    value: "11223344",
  });
  expect(result?.extraSettings.some((setting) => setting.label === "Hashes")).toBe(false);
});

test("reconstructs Civitai links from resource metadata", () => {
  const result = interpretGeneration(
    {
      parameters:
        'A city at dusk\nSteps: 8, Sampler: euler, CFG scale: 1, Seed: 1, Civitai resources: [{"type":"checkpoint","modelVersionId":3112728,"modelName":"LUSTIFY! [NSFW checkpoint]","modelVersionName":"v10 (Krea 2)"},{"type":"lora","weight":0.8,"modelVersionId":3430328,"modelName":"Malfoid","modelVersionName":"v1.0"}]',
    },
    "city.jpg",
  );
  expect(result?.models).toContainEqual({
    kind: "Checkpoint",
    name: "LUSTIFY! [NSFW checkpoint]",
    version: "v10 (Krea 2)",
    url: "https://civitai.com/model-versions/3112728",
  });
  expect(result?.models).toContainEqual({
    kind: "LoRA",
    name: "Malfoid",
    strength: "0.8",
    version: "v1.0",
    url: "https://civitai.com/model-versions/3430328",
  });
});

test("attaches a Model hash to the checkpoint for Civitai lookup", () => {
  const result = interpretGeneration(
    {
      parameters:
        'A city at dusk\nSteps: 8, Sampler: Euler, Scheduler: Simple, CFG scale: 1, Seed: 1, Model: krea2TurboINT8, Model hash: 289dd56716, Lora hashes: "Krea2M4lfoid: 177880c00d8b"',
    },
    "city.png",
  );
  expect(result?.models).toContainEqual({
    kind: "Checkpoint",
    name: "krea2TurboINT8",
    hash: "289dd56716",
  });
  expect(result?.models).toContainEqual({
    kind: "LoRA",
    name: "Krea2M4lfoid",
    strength: undefined,
    hash: "177880c00d8b",
  });
});

test("reads AIR entries inside Civitai resources JSON", () => {
  const result = interpretGeneration(
    {
      parameters:
        'A city at dusk\nSteps: 8, Sampler: euler, CFG scale: 1, Seed: 1, Model: base, Lora hashes: "grain: aabbcc11", Civitai resources: [{"weight":1.0,"air":"urn:air:krea2:lora:civitai:3021116@3430328"}]',
    },
    "city.png",
  );
  expect(result?.models).toContainEqual({
    kind: "LoRA",
    name: "grain",
    strength: "1",
    hash: "aabbcc11",
    url: "https://civitai.com/models/3021116?modelVersionId=3430328",
  });
});

test("links an AIR resource to the matching local model", () => {
  const result = interpretGeneration(
    {
      parameters:
        "A city at dusk\nSteps: 8, Sampler: euler, CFG scale: 1, Seed: 1, Model: krea2, Civitai resources: air: urn:air:krea2:checkpoint:civitai:573152@3112728",
    },
    "city.png",
  );
  expect(result?.models).toEqual([
    {
      kind: "Checkpoint",
      name: "krea2",
      url: "https://civitai.com/models/573152?modelVersionId=3112728",
    },
  ]);
});

test("recognizes Stable Diffusion metadata and ignores unrelated or malformed comments", () => {
  const result = interpretGeneration(
    {
      prompt: "invalid",
      parameters:
        'Clouds over cliffs\n<lora:grain:0.7>\nNegative prompt: fog, noise\nSteps: 20, Sampler: Euler a, CFG scale: 7, Seed: 123, Model: "cliffs, v2", Size: 512x768',
    },
    "test.png",
  );
  expect(result?.source).toBe("Stable Diffusion");
  expect(result?.positive).toEqual(["Clouds over cliffs\n<lora:grain:0.7>"]);
  expect(result?.negative).toEqual(["fog, noise"]);
  expect(result?.models).toContainEqual({ kind: "Checkpoint", name: "cliffs, v2" });
  expect(result?.extraSettings).toContainEqual({ label: "Size", value: "512x768" });
  expect(
    interpretGeneration(
      { parameters: "Just a photo description.", workflow: '{"nodes":' },
      "test.jpg",
    ),
  ).toBeNull();
});
