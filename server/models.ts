import {
  basename,
  delimiter,
  dirname,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { realpath, readdir, stat } from "node:fs/promises";
import {
  modelFamily,
  normalizeModelStem,
  type GenerationDetails,
  type GenerationModel,
  type ModelKind,
  type SafetensorsInfo,
} from "../shared/library";
import { parseSafetensorsMetadata } from "./comfy";

export interface ModelSidecar {
  name?: string;
  version?: string;
  baseModel?: string;
  triggers?: string[];
  tags?: string[];
  notes?: string;
  hash?: string;
  sha256?: string;
  autoV3?: string;
  versionId?: number;
  url?: string;
  provider?: "civitai" | "huggingface" | "other";
  originalFilename?: string;
}

export const comfyFolderKinds: ReadonlyArray<readonly [string, ModelKind]> = [
  ["checkpoints", "Checkpoint"],
  ["diffusion_models", "Diffusion model"],
  ["unet", "Diffusion model"],
  ["unet_gguf", "Diffusion model"],
  ["loras", "LoRA"],
  ["embeddings", "Embedding"],
  ["controlnet", "ControlNet"],
  ["upscale_models", "Upscaler"],
  ["ultralytics", "Detector"],
  ["vae", "VAE"],
  ["text_encoders", "Text encoder"],
  ["clip", "Text encoder"],
  ["clip_vision", "Text encoder"],
  ["clip_gguf", "Text encoder"],
];

const allowedFolders = new Map<string, ModelKind>(comfyFolderKinds);

const modelFolders: Record<ModelKind, string[]> = {
  Checkpoint: ["checkpoints", "diffusion_models", "unet", "unet_gguf"],
  "Diffusion model": ["diffusion_models", "unet", "unet_gguf", "checkpoints"],
  Model: ["checkpoints", "diffusion_models", "unet", "upscale_models", "controlnet"],
  LoRA: ["loras"],
  Embedding: ["embeddings"],
  ControlNet: ["controlnet"],
  Upscaler: ["upscale_models"],
  Detector: ["ultralytics"],
  VAE: ["vae"],
  "Text encoder": ["text_encoders", "clip", "clip_vision", "clip_gguf"],
};

const weights = /\.(safetensors|ckpt|gguf|pth|pt|bin)$/i;
const previewSuffixes = [
  ".preview.webp",
  ".preview.png",
  ".preview.jpg",
  ".preview.jpeg",
  ".webp",
  ".png",
  ".jpg",
  ".jpeg",
];

const sidecarCache = new Map<string, Promise<ModelSidecar | null>>();

export function modelRoots() {
  const configured = process.env.IMAGE_WALKER_MODELS;
  if (configured) return configured.split(delimiter).filter(Boolean);
  const library = process.env.IMAGE_WALKER_LIBRARY;
  return library ? [join(dirname(library), "models")] : [];
}

function isWithin(root: string, target: string) {
  const rel = relative(root, target);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

function positiveInteger(value: unknown) {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isInteger(number) && number > 0 ? number : undefined;
}

function cleanText(value: unknown, maxLength = 240) {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : undefined;
}

function stripHtml(raw: string) {
  return raw
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const baseAliases: ReadonlyArray<readonly [RegExp, string]> = [
  [/^krea[\s_-]*2\b/i, "Krea 2"],
  [/^moss(?:[\s_-]*image)?\b/i, "MOSS Image"],
  [/^illustrious\b/i, "Illustrious"],
  [/^noobai\b/i, "NoobAI"],
  [/^pony\b/i, "Pony"],
  [/^flux[\s._-]*2\b/i, "Flux.2"],
  [/^flux[\s._-]*1?\b/i, "Flux.1"],
  [/^qwen[\s_-]*3\b/i, "Qwen 3"],
  [/^qwen(?:[\s_-]*image)?/i, "Qwen Image"],
  [/^z[\s_-]*image/i, "Z-Image"],
  [/^anima\b/i, "Anima"],
  [/^ideogram[\s_-]*4\b/i, "Ideogram 4"],
  [/^minimax[\s_-]*h3\b/i, "MiniMax H3"],
  [/^wan[\s._-]*2(?:\.\d+)?\b/i, "Wan 2.2"],
  [/^fibo[\s_-]*2\b/i, "Fibo 2"],
  [/^kandinsky\b/i, "Kandinsky"],
  [/^seedvr2?\b/i, "SeedVR2"],
  [/^sdxl\b/i, "SDXL"],
  [/^sd[\s._-]*1\.?5\b/i, "SD 1.5"],
  [/^sd[\s._-]*3(?:\.5)?\b/i, "SD 3.5"],
  [/^auraflow\b/i, "AuraFlow"],
  [/^hunyuan/i, "Hunyuan"],
];

export function normalizeBaseModel(raw?: string | null, fallbackPath?: string): string | undefined {
  const candidate = raw?.trim();
  if (candidate && !/^(unknown|other|none)$/i.test(candidate)) {
    for (const [pattern, label] of baseAliases) {
      if (pattern.test(candidate)) return label;
    }
    return candidate.slice(0, 60);
  }
  if (!fallbackPath) return undefined;
  const normalized = fallbackPath.replaceAll("\\", "/").replace(/^\/+/, "");
  const segments = normalized.split("/");
  const probes = segments.length > 1 ? [segments[0]!, segments.at(-1)!] : [segments[0]!];
  for (const probe of probes) {
    for (const [pattern, label] of baseAliases) {
      if (pattern.test(probe)) return label;
    }
  }
  return undefined;
}

function parseTrustedUrl(
  raw: unknown,
): { url: string; provider: "civitai" | "huggingface" | "other" } | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    const provider =
      host === "civitai.com" ||
      host.endsWith(".civitai.com") ||
      host === "civitai.red" ||
      host.endsWith(".civitai.red")
        ? "civitai"
        : host === "huggingface.co" || host.endsWith(".huggingface.co")
          ? "huggingface"
          : "other";
    return { url: parsed.toString(), provider };
  } catch {
    return null;
  }
}

export function computeModelIdentity(
  kind: ModelKind,
  name: string,
  version?: string | null,
  hash?: string | null,
  url?: string | null,
): string {
  const family = modelFamily(kind);
  const cleanHash = hash?.trim().replace(/^0x/i, "").toLowerCase();
  if (cleanHash && /^[a-f0-9]{8,64}$/.test(cleanHash)) {
    return Bun.SHA256.hash(JSON.stringify([family, cleanHash.slice(0, 10)]), "hex");
  }
  const versionMatch =
    url?.match(/[?&]modelVersionId=(\d+)/)?.[1] ?? url?.match(/\/model-versions\/(\d+)/)?.[1];
  if (versionMatch) {
    return Bun.SHA256.hash(JSON.stringify([family, `civitai-v:${versionMatch}`]), "hex");
  }
  return Bun.SHA256.hash(
    JSON.stringify([family, [normalizeModelStem(name), (version ?? "").trim().toLowerCase()]]),
    "hex",
  );
}

function parseSidecar(value: unknown): ModelSidecar | null {
  if (!value || typeof value !== "object") return null;
  const data = value as Record<string, unknown> & {
    civitai?: {
      modelId?: unknown;
      id?: unknown;
      name?: unknown;
      baseModel?: unknown;
      trainedWords?: unknown;
    };
  };
  const modelId = positiveInteger(data.model_id ?? data.civitai?.modelId);
  const versionId = positiveInteger(data.version_id ?? data.civitai?.id);
  const sha256 =
    typeof data.sha256 === "string" && /^[a-f0-9]{10,64}$/i.test(data.sha256)
      ? data.sha256.toLowerCase()
      : undefined;
  const autoV3 =
    typeof data.autov3 === "string" && /^[a-f0-9]{10,64}$/i.test(data.autov3)
      ? data.autov3.toLowerCase()
      : undefined;
  const name = cleanText(data.display_name, 200) ?? cleanText(data.model_name, 200);
  const rawVersion =
    cleanText(data.display_version, 100) ??
    cleanText(data.version_name, 100) ??
    cleanText(data.civitai?.name, 100);
  const version = rawVersion && !/^unknown$/i.test(rawVersion) ? rawVersion : undefined;
  const baseModel = normalizeBaseModel(
    cleanText(data.base_model, 80) ?? cleanText(data.civitai?.baseModel, 80),
  );
  const hash = sha256
    ? sha256.slice(0, 10).toUpperCase()
    : autoV3
      ? autoV3.slice(0, 10).toUpperCase()
      : undefined;

  let url: string | undefined;
  let provider: "civitai" | "huggingface" | "other" | undefined;
  if (modelId && versionId) {
    url = `https://civitai.com/models/${modelId}?modelVersionId=${versionId}`;
    provider = "civitai";
  } else {
    const candidate =
      parseTrustedUrl(data.source_url) ??
      parseTrustedUrl(data.hf_url) ??
      parseTrustedUrl(data.web_url) ??
      parseTrustedUrl(data.source);
    if (candidate) {
      url = candidate.url;
      provider = candidate.provider;
    } else if (typeof data.repo_id === "string" && /^[\w.-]+\/[\w.-]+$/.test(data.repo_id.trim())) {
      url = `https://huggingface.co/${data.repo_id.trim()}`;
      provider = "huggingface";
    }
  }

  const words = data.trainedWords ?? data.trained_words ?? data.civitai?.trainedWords;
  const triggers = Array.isArray(words)
    ? [
        ...new Set(
          words
            .filter((v): v is string => typeof v === "string")
            .map((v) => v.trim())
            .filter((v) => v.length > 0 && v.length <= 200),
        ),
      ].slice(0, 50)
    : [];

  const tags = Array.isArray(data.tags)
    ? [
        ...new Set(
          data.tags
            .filter((v): v is string => typeof v === "string")
            .map((v) => v.trim())
            .filter((v) => v.length > 0 && v.length <= 64),
        ),
      ].slice(0, 30)
    : [];

  const rawNotes = cleanText(data.notes, 4000) ?? cleanText(data.modelDescription, 4000);
  const notes = rawNotes ? stripHtml(rawNotes).slice(0, 2000) || undefined : undefined;
  const originalFilename = cleanText(data.original_filename, 260);

  if (
    !name &&
    !version &&
    !baseModel &&
    !hash &&
    !url &&
    !triggers.length &&
    !tags.length &&
    !notes &&
    !originalFilename
  )
    return null;

  return {
    ...(name ? { name } : {}),
    ...(version ? { version } : {}),
    ...(baseModel ? { baseModel } : {}),
    ...(triggers.length ? { triggers } : {}),
    ...(tags.length ? { tags } : {}),
    ...(notes ? { notes } : {}),
    ...(hash ? { hash } : {}),
    ...(sha256 ? { sha256 } : {}),
    ...(autoV3 ? { autoV3 } : {}),
    ...(versionId ? { versionId } : {}),
    ...(url ? { url } : {}),
    ...(provider ? { provider } : {}),
    ...(originalFilename ? { originalFilename } : {}),
  };
}

function safeRelativeSegments(raw: string) {
  const normalized = raw.replaceAll("\\", "/").replace(/^\/+/, "");
  const parts = normalized.split("/");
  if (!normalized || parts.some((p) => !p || p === "." || p === "..")) return null;
  return normalized;
}

async function readSidecar(kind: ModelKind, name: string, roots: string[]) {
  const relativePath = safeRelativeSegments(name);
  if (!relativePath) return null;
  const withoutExtension = relativePath.replace(weights, "");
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
  let job = sidecarCache.get(key);
  if (!job) {
    job = Bun.file(full)
      .slice(0, 2 * 1024 * 1024)
      .json()
      .then(parseSidecar)
      .catch(() => null);
    if (sidecarCache.size >= 4096) sidecarCache.delete(sidecarCache.keys().next().value!);
    sidecarCache.set(key, job);
  }
  return job;
}

export interface LocalModelEntry {
  identity: string;
  kind: ModelKind;
  comfyFolder: string;
  relativeFile: string;
  stemPath: string;
  baseStem: string;
  bytes: number;
  modified: number;
  hasPreview: boolean;
  sidecar: ModelSidecar | null;
  baseModel?: string;
}

interface LocalCatalogIndex {
  scannedAt: number;
  entries: LocalModelEntry[];
  byHash: Map<string, LocalModelEntry>;
  byVersionId: Map<number, LocalModelEntry>;
  byFamilyPath: Map<string, LocalModelEntry>;
  byFamilyStem: Map<string, LocalModelEntry>;
  byOriginalStem: Map<string, LocalModelEntry>;
}

const catalogCache = new Map<
  string,
  { value?: LocalCatalogIndex; pending?: Promise<LocalCatalogIndex> }
>();
const catalogTtlMs = 45_000;

function stem(name: string) {
  return basename(name.replaceAll("\\", "/")).replace(weights, "").normalize("NFC").toLowerCase();
}

async function scanLocalCatalog(roots: string[]): Promise<LocalCatalogIndex> {
  const entries: LocalModelEntry[] = [];
  const seenFiles = new Set<string>();

  for (const rawRoot of roots) {
    const canonicalRoot = await realpath(resolve(rawRoot)).catch(() => null);
    if (!canonicalRoot) continue;

    for (const [comfyFolder, kind] of comfyFolderKinds) {
      const topDir = join(canonicalRoot, comfyFolder);
      if ((await realpath(topDir).catch(() => null)) !== topDir) continue;

      const queue: Array<{ abs: string; rel: string }> = [{ abs: topDir, rel: "" }];
      let visited = 0;
      for (const dir of queue) {
        const items = await readdir(dir.abs, { withFileTypes: true }).catch(() => null);
        if (!items) continue;
        const namesInDir = new Set<string>();
        for (const item of items) {
          if (!item.name.startsWith(".") && item.isFile() && !item.isSymbolicLink()) {
            namesInDir.add(item.name);
          }
        }
        for (const item of items) {
          if (item.name.startsWith(".") || item.isSymbolicLink()) continue;
          const absPath = join(dir.abs, item.name);
          const relPath = dir.rel ? `${dir.rel}/${item.name}` : item.name;
          if (item.isDirectory()) {
            if (
              (await realpath(absPath).catch(() => null)) === absPath &&
              isWithin(canonicalRoot, absPath)
            ) {
              queue.push({ abs: absPath, rel: relPath });
            }
            continue;
          }
          if (!item.isFile() || !weights.test(item.name)) continue;
          const dedupeKey = `${comfyFolder}:${relPath.toLowerCase()}`;
          if (seenFiles.has(dedupeKey)) continue;
          seenFiles.add(dedupeKey);

          if (++visited % 96 === 0) await Bun.sleep(1);
          const info = await stat(absPath).catch(() => null);
          if (!info?.isFile()) continue;

          const baseWithoutExt = item.name.replace(weights, "");
          const hasSidecarFile = namesInDir.has(`${baseWithoutExt}.metadata.json`);
          const sidecar = hasSidecarFile
            ? await safeSidecar(join(dir.abs, `${baseWithoutExt}.metadata.json`))
            : null;
          const hasPreview = previewSuffixes.some((suffix) =>
            namesInDir.has(`${baseWithoutExt}${suffix}`),
          );
          const stemPath = normalizeModelStem(relPath);
          const baseModel = normalizeBaseModel(sidecar?.baseModel, relPath);
          const identity = computeModelIdentity(
            kind,
            stemPath,
            sidecar?.version,
            sidecar?.hash,
            sidecar?.url,
          );

          entries.push({
            identity,
            kind,
            comfyFolder,
            relativeFile: relPath,
            stemPath,
            baseStem: stem(item.name),
            bytes: info.size,
            modified: info.mtimeMs,
            hasPreview,
            sidecar,
            ...(baseModel ? { baseModel } : {}),
          });
        }
      }
    }
  }

  const byHash = new Map<string, LocalModelEntry>();
  const byVersionId = new Map<number, LocalModelEntry>();
  const byFamilyPath = new Map<string, LocalModelEntry>();
  const byFamilyStem = new Map<string, LocalModelEntry>();
  const byOriginalStem = new Map<string, LocalModelEntry>();

  for (const entry of entries) {
    const family = modelFamily(entry.kind);
    byFamilyPath.set(`${family}:${entry.stemPath}`, entry);
    if (!byFamilyStem.has(`${family}:${entry.baseStem}`)) {
      byFamilyStem.set(`${family}:${entry.baseStem}`, entry);
    }
    if (entry.sidecar?.name) {
      const displayStem = stem(entry.sidecar.name);
      if (displayStem && !byFamilyStem.has(`${family}:${displayStem}`)) {
        byFamilyStem.set(`${family}:${displayStem}`, entry);
      }
    }
    if (entry.sidecar?.originalFilename) {
      const origStem = stem(entry.sidecar.originalFilename);
      if (origStem && !byOriginalStem.has(`${family}:${origStem}`)) {
        byOriginalStem.set(`${family}:${origStem}`, entry);
      }
    }
    if (entry.sidecar?.sha256) {
      byHash.set(entry.sidecar.sha256.slice(0, 10), entry);
    }
    if (entry.sidecar?.autoV3) {
      byHash.set(entry.sidecar.autoV3.slice(0, 10), entry);
    }
    if (entry.sidecar?.versionId) {
      byVersionId.set(entry.sidecar.versionId, entry);
    }
  }

  return {
    scannedAt: Date.now(),
    entries,
    byHash,
    byVersionId,
    byFamilyPath,
    byFamilyStem,
    byOriginalStem,
  };
}

export async function localModelCatalog(
  roots = modelRoots(),
  force = false,
): Promise<LocalCatalogIndex> {
  const key = JSON.stringify(roots.map((r) => resolve(r)));
  const slot = catalogCache.get(key) ?? {};
  if (!force && slot.value && Date.now() - slot.value.scannedAt < catalogTtlMs) {
    return slot.value;
  }
  if (!force && slot.pending) return slot.pending;
  const job = scanLocalCatalog(roots).then((result) => {
    catalogCache.set(key, { value: result });
    return result;
  });
  catalogCache.set(key, { value: slot.value, pending: job });
  try {
    return await job;
  } catch (err) {
    catalogCache.delete(key);
    throw err;
  }
}

export function matchCatalogModel(
  catalog: LocalCatalogIndex,
  model: { kind: ModelKind; name: string; hash?: string | null; url?: string | null },
): LocalModelEntry | undefined {
  const family = modelFamily(model.kind);
  const cleanHash = model.hash?.trim().replace(/^0x/i, "").toLowerCase();
  if (cleanHash && cleanHash.length >= 10) {
    const found = catalog.byHash.get(cleanHash.slice(0, 10));
    if (found && modelFamily(found.kind) === family) return found;
  }
  const versionMatch =
    model.url?.match(/[?&]modelVersionId=(\d+)/)?.[1] ??
    model.url?.match(/\/model-versions\/(\d+)/)?.[1];
  if (versionMatch) {
    const found = catalog.byVersionId.get(Number(versionMatch));
    if (found && modelFamily(found.kind) === family) return found;
  }
  const normalizedPath = normalizeModelStem(model.name);
  const exact = catalog.byFamilyPath.get(`${family}:${normalizedPath}`);
  if (exact) return exact;

  const base = stem(model.name);
  return (
    catalog.byOriginalStem.get(`${family}:${base}`) ?? catalog.byFamilyStem.get(`${family}:${base}`)
  );
}

function applySidecar(model: GenerationModel, sidecar: ModelSidecar, fallbackBaseModel?: string) {
  if (sidecar.triggers?.length) model.triggers = sidecar.triggers;
  if (sidecar.hash) model.hash ??= sidecar.hash;
  if (sidecar.url) model.url ??= sidecar.url;
  if (sidecar.name) model.linkName ??= sidecar.name;
  if (sidecar.version) model.version ??= sidecar.version;
  const base = sidecar.baseModel ?? fallbackBaseModel;
  if (base) model.baseModel ??= base;
}

export async function enrichGeneration(generation: GenerationDetails, roots = modelRoots()) {
  if (!roots.length) return;
  let catalog: LocalCatalogIndex | undefined;
  await Promise.all(
    generation.models.map(async (model) => {
      const direct = await readSidecar(model.kind, model.name, roots);
      if (direct) {
        applySidecar(model, direct, normalizeBaseModel(direct.baseModel, model.name));
        return;
      }
      catalog ??= await localModelCatalog(roots).catch(() => undefined);
      if (!catalog) return;
      const matched = matchCatalogModel(catalog, model);
      if (matched?.sidecar) {
        applySidecar(model, matched.sidecar, matched.baseModel);
      } else if (matched?.baseModel) {
        model.baseModel ??= matched.baseModel;
      }
    }),
  );
}

export async function resolveModelPreviewFile(
  comfyFolder: string,
  relativeFile: string,
  roots = modelRoots(),
): Promise<string | null> {
  if (!allowedFolders.has(comfyFolder)) return null;
  const safeRel = safeRelativeSegments(relativeFile);
  if (!safeRel) return null;
  const withoutExt = safeRel.replace(weights, "");

  for (const rawRoot of roots) {
    const canonicalRoot = await realpath(resolve(rawRoot)).catch(() => null);
    if (!canonicalRoot) continue;
    const folderDir = join(canonicalRoot, comfyFolder);
    if ((await realpath(folderDir).catch(() => null)) !== folderDir) continue;

    for (const suffix of previewSuffixes) {
      const candidate = resolve(folderDir, `${withoutExt}${suffix}`);
      if (!isWithin(folderDir, candidate)) continue;
      const real = await realpath(candidate).catch(() => null);
      if (real !== candidate) continue;
      const info = await stat(real).catch(() => null);
      if (info?.isFile() && info.size > 0 && info.size <= 32 * 1024 * 1024) {
        return real;
      }
    }
  }
  return null;
}

export async function readLocalSafetensorsHeader(
  comfyFolder: string,
  relativeFile: string,
  roots = modelRoots(),
): Promise<SafetensorsInfo | null> {
  if (!allowedFolders.has(comfyFolder) || extname(relativeFile).toLowerCase() !== ".safetensors") {
    return null;
  }
  const safeRel = safeRelativeSegments(relativeFile);
  if (!safeRel) return null;

  for (const rawRoot of roots) {
    const canonicalRoot = await realpath(resolve(rawRoot)).catch(() => null);
    if (!canonicalRoot) continue;
    const folderDir = join(canonicalRoot, comfyFolder);
    const candidate = resolve(folderDir, safeRel);
    if (!isWithin(folderDir, candidate)) continue;
    const real = await realpath(candidate).catch(() => null);
    if (real !== candidate) continue;
    const info = await stat(real).catch(() => null);
    if (!info?.isFile() || info.size < 16) continue;

    try {
      const file = Bun.file(real);
      const lengthBytes = new DataView(await file.slice(0, 8).arrayBuffer());
      const headerLength = Number(lengthBytes.getBigUint64(0, true));
      if (
        !Number.isSafeInteger(headerLength) ||
        headerLength <= 2 ||
        headerLength > 8 * 1024 * 1024
      ) {
        return null;
      }
      if (8 + headerLength > info.size) return null;
      const headerJson = (await file.slice(8, 8 + headerLength).json()) as Record<string, unknown>;
      const metadata = headerJson?.__metadata__;
      if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return null;
      return parseSafetensorsMetadata(metadata as Record<string, unknown>, "local");
    } catch {
      return null;
    }
  }
  return null;
}

type Reference = { name: string; hash?: string | null; url?: string | null };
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
        (!!meta?.name && stem(meta.name) === stem(reference.name)) ||
        (!!meta?.originalFilename && stem(meta.originalFilename) === stem(reference.name));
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
