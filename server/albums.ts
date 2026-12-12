import { join } from "node:path";
import type { GenerationDetails, GenerationModel } from "../shared/library";

interface AlbumModel {
  name?: string;
  version?: string;
  url?: string;
}

interface Album {
  model: AlbumModel;
}

const cache = new Map<string, Promise<Album | null>>();

function positiveInteger(value: unknown) {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isInteger(number) && number > 0 ? number : undefined;
}

function text(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

async function readAlbum(folder: string): Promise<Album | null> {
  const file = Bun.file(join(folder, "metadata.json"));
  if (!(await file.exists())) return null;
  const data = (await file.json().catch(() => null)) as Record<string, unknown> | null;
  if (!data || !Array.isArray(data.images)) return null;
  const modelId = positiveInteger(data.model_id);
  const versionId = positiveInteger(data.version_id);
  const name = text(data.model_name);
  const version = text(data.version_name);
  const url =
    modelId && versionId
      ? `https://civitai.com/models/${modelId}?modelVersionId=${versionId}`
      : undefined;
  if (!name && !version && !url) return null;
  return {
    model: {
      ...(name ? { name } : {}),
      ...(version ? { version } : {}),
      ...(url ? { url } : {}),
    },
  };
}

export function albumMetadata(folder: string) {
  let job = cache.get(folder);
  if (!job) {
    job = readAlbum(folder).catch(() => null);
    cache.set(folder, job);
  }
  return job;
}

function albumModel(model: AlbumModel): GenerationModel {
  return {
    kind: "Checkpoint",
    name: model.name ?? "Civitai checkpoint",
    ...(model.version ? { version: model.version } : {}),
    ...(model.url ? { url: model.url } : {}),
    ...(model.name ? { linkName: model.name } : {}),
  };
}

export function applyAlbum(generation: GenerationDetails | null, album: Album | null) {
  const model = album?.model;
  if (!model) return generation;
  if (!generation) {
    return {
      source: "Stable Diffusion",
      positive: [],
      negative: [],
      textInputs: [],
      models: [albumModel(model)],
      passes: [],
      extraSettings: [],
      workflow: null,
      apiGraph: null,
    } satisfies GenerationDetails;
  }
  const baseKinds = new Set(["Checkpoint", "Diffusion model", "Model"]);
  let target = generation.models.find((entry) => baseKinds.has(entry.kind));
  if (!target) {
    target = albumModel(model);
    generation.models.push(target);
  } else {
    if (model.name) target.linkName ??= model.name;
    if (model.version) target.version ??= model.version;
    if (model.url) target.url ??= model.url;
  }
  const hash = generation.extraSettings.find((setting) => setting.label === "Model hash")?.value;
  if (hash) target.hash ??= hash;
  return generation;
}
