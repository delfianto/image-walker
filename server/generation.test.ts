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
