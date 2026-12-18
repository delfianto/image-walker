import { delimiter, dirname, join, resolve, basename } from "node:path";
import { realpath, readdir, stat } from "node:fs/promises";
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
  if (relative.split("/").some((p) => p === ".." || p === ".")) return null;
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
    const sidecar = await safeSidecar(path);
    if (sidecar) return sidecar;
  }
  return null;
}

async function safeSidecar(path: string) {
  const full = resolve(path);
  if ((await realpath(full).catch(() => null)) !== full) return null;
  const info = await stat(full).catch(() => null);
  if (!info?.isFile() || info.size > 2 * 1024 * 1024) return null;
  const key = JSON.stringify([full, info.ino, info.ctimeMs, info.size]);
  let job = cache.get(key);
  if (!job) {
    job = Bun.file(full)
      .slice(0, 2 * 1024 * 1024)
      .json()
      .then(parseSidecar)
      .catch(() => null);
    if (cache.size >= 1024) cache.delete(cache.keys().next().value!);
    cache.set(key, job);
  }
  return job;
}

export async function enrichGeneration(generation: GenerationDetails, roots = modelRoots()) {
  await Promise.all(
    generation.models.map(async (model) => {
      const sidecar = await readSidecar(model.kind, model.name, roots);
      if (!sidecar) return;
      if (sidecar.triggers) model.triggers = sidecar.triggers;
      if (sidecar.hash) model.hash ??= sidecar.hash;
      if (sidecar.url) model.url ??= sidecar.url;
      if (sidecar.name) model.linkName ??= sidecar.name;
    }),
  );
}

type Reference = { name: string; hash?: string | null; url?: string | null };
const weights = /\.(safetensors|ckpt|gguf|pth|pt|bin)$/i;
function stem(name: string) {
  return basename(name.replaceAll("\\", "/")).replace(weights, "").normalize("NFC").toLowerCase();
}
export async function inventory(reference: Reference, roots = modelRoots()) {
  let incomplete = !roots.length,
    unidentified = false;
  const hash = reference.hash?.toLowerCase();
  const version = reference.url?.match(/[?&]modelVersionId=(\d+)/)?.[1];
  const strong = !!(hash && /^[a-f0-9]{10,64}$/.test(hash));
  let possible: string | undefined;
  const folders = roots.map((root) => resolve(root));
  let visited = 0;
  for (const folder of folders) {
    if ((await realpath(folder).catch(() => null)) !== folder) {
      incomplete = true;
      continue;
    }
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => null);
    if (!entries) {
      incomplete = true;
      continue;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
      const path = join(folder, entry.name);
      if (entry.isDirectory()) {
        folders.push(path);
        continue;
      }
      if (!entry.isFile() || !weights.test(entry.name)) continue;
      if (++visited % 64 === 0) await Bun.sleep(1);
      const meta = await safeSidecar(path.replace(weights, ".metadata.json"));
      const sameName =
        stem(reference.name) === stem(entry.name) ||
        (!!meta?.name && stem(meta.name) === stem(reference.name));
      const localHash = meta?.hash?.toLowerCase();
      const localVersion = meta?.url?.match(/[?&]modelVersionId=(\d+)/)?.[1];
      if (strong && localHash && hash!.slice(0, 10) !== localHash.slice(0, 10)) continue;
      if (version && localVersion && version !== localVersion) continue;
      if ((strong && localHash) || (version && localVersion)) {
        return {
          status: "Available",
          reason: strong && localHash ? "Sidecar hash prefix matches." : "Sidecar version matches.",
          file: entry.name,
          triggers: meta?.triggers,
        };
      }
      unidentified = true;
      if (sameName) possible = entry.name;
    }
  }
  if (possible)
    return { status: "Possible match", file: possible, reason: "Only the name matches." };
  if (incomplete || unidentified || (!strong && !version))
    return {
      status: "Unknown",
      reason: incomplete
        ? "Some model folders are unavailable."
        : "Insufficient version or hash evidence.",
    };
  return { status: "Missing", reason: "No matching version in the scanned model folders." };
}
