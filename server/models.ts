import { delimiter, dirname, join } from "node:path";
import type { GenerationDetails, GenerationModel } from "../shared/library";

interface ModelSidecar {
  name?: string;
  triggers?: string[];
  hash?: string;
  url?: string;
}

const modelFolders: Record<GenerationModel["kind"], string[]> = {
  Checkpoint: ["checkpoints", "diffusion_models", "unet"],
  "Diffusion model": ["diffusion_models", "unet", "checkpoints"],
  Model: ["checkpoints", "diffusion_models", "unet"],
  LoRA: ["loras"],
  VAE: ["vae"],
  "Text encoder": ["text_encoders", "clip", "clip_vision"],
};

const cache = new Map<string, Promise<ModelSidecar | null>>();

function modelRoots() {
  const configured = process.env.IMAGE_WALKER_MODELS;
  if (configured) return configured.split(delimiter).filter(Boolean);
  const library = process.env.IMAGE_WALKER_LIBRARY;
  return library ? [join(dirname(library), "models")] : [];
}

function positiveInteger(value: unknown) {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isInteger(number) && number > 0 ? number : undefined;
}

function parseSidecar(value: unknown): ModelSidecar | null {
  if (!value || typeof value !== "object") return null;
  const data = value as Record<string, unknown> & {
    civitai?: { modelId?: unknown; id?: unknown };
  };
  const modelId = positiveInteger(data.model_id ?? data.civitai?.modelId);
  const versionId = positiveInteger(data.version_id ?? data.civitai?.id);
  const sha256 =
    typeof data.sha256 === "string" && /^[a-f0-9]{10,64}$/i.test(data.sha256)
      ? data.sha256
      : undefined;
  const autoV3 =
    typeof data.autov3 === "string" && /^[a-f0-9]{10,64}$/i.test(data.autov3)
      ? data.autov3
      : undefined;
  const name =
    typeof data.model_name === "string" && data.model_name.trim()
      ? data.model_name.trim()
      : undefined;
  const hash = sha256 ? sha256.slice(0, 10).toUpperCase() : autoV3?.toUpperCase();
  const url =
    modelId && versionId
      ? `https://civitai.com/models/${modelId}?modelVersionId=${versionId}`
      : undefined;
  const words =
    data.trainedWords ??
    data.trained_words ??
    (data.civitai as Record<string, unknown> | undefined)?.trainedWords;
  const triggers = Array.isArray(words)
    ? words.filter((v): v is string => typeof v === "string" && v.length <= 200).slice(0, 50)
    : [];
  if (!name && !hash && !url && !triggers.length) return null;
  return {
    ...(triggers.length ? { triggers } : {}),
    ...(name ? { name } : {}),
    ...(hash ? { hash } : {}),
    ...(url ? { url } : {}),
  };
}

async function readSidecar(kind: GenerationModel["kind"], name: string, roots: string[]) {
  const relative = name.replaceAll("\\", "/").replace(/^\/+/, "");
  const withoutExtension = relative.replace(/\.(?:safetensors|ckpt|pt|pth|bin|gguf)$/i, "");
  const candidates = new Set<string>();
  for (const root of roots) {
    for (const folder of modelFolders[kind] ?? []) {
      candidates.add(join(root, folder, `${withoutExtension}.metadata.json`));
      const base = withoutExtension.split("/").at(-1);
      if (base && base !== withoutExtension) {
        candidates.add(join(root, folder, `${base}.metadata.json`));
      }
    }
  }
  for (const path of candidates) {
    const file = Bun.file(path);
    if (!(await file.exists())) continue;
    return parseSidecar(await file.json().catch(() => null));
  }
  return null;
}

function modelSidecar(kind: GenerationModel["kind"], name: string, roots: string[]) {
  const key = `${roots.join("\0")}\0${kind}\0${name}`;
  let job = cache.get(key);
  if (!job) {
    job = readSidecar(kind, name, roots).catch(() => null);
    cache.set(key, job);
  }
  return job;
}

export async function enrichGeneration(generation: GenerationDetails, roots = modelRoots()) {
  await Promise.all(
    generation.models.map(async (model) => {
      const sidecar = await modelSidecar(model.kind, model.name, roots);
      if (!sidecar) return;
      if (sidecar.triggers) model.triggers = sidecar.triggers;
      if (sidecar.hash) model.hash ??= sidecar.hash;
      if (sidecar.url) model.url ??= sidecar.url;
      if (sidecar.name) model.linkName ??= sidecar.name;
    }),
  );
}
