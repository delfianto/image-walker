import { rooted } from "./roots";
import { facetKinds, rule, token, type Rule } from "./search";
export type MediaGalleryView = "folders" | "walk" | "wall";
export type LibraryView =
  | MediaGalleryView
  | "collections"
  | "history"
  | "models"
  | "prompts"
  | "duplicates"
  | "analytics";

const validViews = new Set<string>([
  "folders",
  "walk",
  "wall",
  "collections",
  "history",
  "models",
  "prompts",
  "duplicates",
  "analytics",
]);

export function readLibraryView(value: string | null): LibraryView {
  return value && validViews.has(value) ? (value as LibraryView) : "folders";
}

export interface MediaItem {
  revision?: string;
  path: string;
  name: string;
  folder: string;
  kind: "image" | "video";
  modified: number;
  bytes: number;
}

export interface Folder {
  path: string;
  name: string;
  count: number;
  cover: MediaItem | null;
}

export interface FolderTreeNode {
  path: string;
  name: string;
  parent: string;
  count: number;
}

export interface FavoriteChange {
  libraryId: string;
  items: Pick<GalleryItem, "path" | "revision">[];
  favorite: boolean;
}
export interface GalleryItem extends MediaItem {
  width?: number | null;
  height?: number | null;
  model?: string | null;
  favorite: boolean;
  revision: string;
  rating?: number | null;
  groups?: string[];
}

export interface LibraryPage {
  scannedAt: number;
  /** Stable across scans that leave the media index unchanged. */
  snapshot: number;
  libraryId: string;
  folder: string;
  location: string;
  folders: Folder[];
  items: GalleryItem[];
  next: string | null;
  total: number;
  generationIndex: GenerationIndexStatus;
}

export function mediaUrl(
  action: "thumbnail" | "original" | "details" | "workflow" | "api-graph",
  item: MediaItem,
  root?: string,
) {
  return rooted(
    `/api/${action}?${new URLSearchParams({ path: item.path, v: item.revision ?? `${item.modified}-${item.bytes}` })}`,
    root,
  );
}

export const thumbnailSizes = [160, 240, 320, 480] as const;
export type ThumbnailSize = (typeof thumbnailSizes)[number];

export function thumbnailSize(pixels: number): ThumbnailSize {
  return thumbnailSizes.find((size) => size >= pixels) ?? 480;
}

export function thumbnailUrl(item: MediaItem, size: ThumbnailSize) {
  const url = mediaUrl("thumbnail", item);
  return size === 480 || item.kind === "video" ? url : url + "&size=" + size;
}

export function modelPreviewUrl(
  model: Pick<CatalogModel, "comfyFolder" | "filename" | "fileModified" | "bytes">,
  root?: string,
) {
  if (!model.comfyFolder || !model.filename) return "";
  return rooted(
    `/api/model-preview?${new URLSearchParams({
      folder: model.comfyFolder,
      file: model.filename,
      v: `${model.fileModified ?? 0}-${model.bytes ?? 0}`,
    })}`,
    root,
  );
}

export type ModelKind =
  | "Checkpoint"
  | "Diffusion model"
  | "Model"
  | "LoRA"
  | "Embedding"
  | "ControlNet"
  | "Upscaler"
  | "Detector"
  | "Text encoder"
  | "VAE";

export function modelFamily(kind: ModelKind): string {
  return kind === "Checkpoint" || kind === "Diffusion model" || kind === "Model" ? "base" : kind;
}

export function normalizeModelStem(name: string): string {
  return name
    .replaceAll("\\", "/")
    .replace(/^\/+/, "")
    .replace(/\.(?:safetensors|ckpt|pt|pth|bin|gguf)$/i, "")
    .normalize("NFC")
    .toLowerCase();
}

export function computeModelKeyHint(model: Pick<GenerationModel, "name" | "hash" | "url">): string {
  if (model.hash?.trim()) return model.hash.trim().slice(0, 10).toLowerCase();
  if (model.url?.trim()) return model.url.trim();
  return normalizeModelStem(model.name);
}

export interface ExplorerModel extends MediaItem {
  identity: string;
  model_kind: ModelKind;
  version?: string;
  hash?: string;
  url?: string;
  amount: number;
  inferred: number;
  triggers: string;
  filename: string;
}

export interface CatalogModel {
  identity: string;
  kind: ModelKind;
  name: string;
  displayName: string;
  filename?: string | null;
  comfyFolder?: string | null;
  version?: string | null;
  baseModel?: string | null;
  hash?: string | null;
  sha256?: string | null;
  url?: string | null;
  provider?: "civitai" | "huggingface" | "other" | null;
  triggers: string[];
  tags: string[];
  notes?: string | null;
  bytes?: number | null;
  fileModified?: number | null;
  installed: boolean;
  onDisk: boolean;
  inComfy: boolean;
  hasPreview: boolean;
  cover?: MediaItem | null;
  amount: number;
  totalAmount: number;
  inferred: number;
  lastUsed?: number | null;
}

export interface ComfyDevice {
  name: string;
  vramTotal: number;
  vramFree: number;
}

export interface ComfyStatus {
  configured: boolean;
  online: boolean;
  url: string | null;
  version?: string;
  devices?: ComfyDevice[];
}

export interface SafetensorsInfo {
  source: "comfy" | "local";
  architecture?: string;
  title?: string;
  resolution?: string;
  rank?: string;
  alpha?: string;
  precision?: string;
  baseModelName?: string;
  steps?: string;
  epochs?: string;
  trainImages?: string;
  software?: string;
  autoV3Hash?: string;
  topTags: { tag: string; count: number }[];
  raw: Record<string, string>;
}

export interface ModelsCatalogResponse {
  comfy: ComfyStatus;
  models: CatalogModel[];
  architectures: string[];
  kinds: ModelKind[];
  counts: {
    all: number;
    installed: number;
    used: number;
    missing: number;
  };
}

export interface GenerationModel {
  triggers?: string[];
  baseModel?: string;
  album?: boolean;
  kind: ModelKind;
  name: string;
  strength?: string;
  hash?: string;
  version?: string;
  url?: string;
  linkName?: string;
}

export interface GenerationSetting {
  label: string;
  value: string;
}

export interface SamplingPass {
  label: string;
  settings: GenerationSetting[];
}

export interface GenerationDetails {
  source: "ComfyUI" | "Stable Diffusion" | "Embedded prompt";
  positive: string[];
  negative: string[];
  textInputs: string[];
  models: GenerationModel[];
  passes: SamplingPass[];
  extraSettings: GenerationSetting[];
  multipleOutputs?: boolean;
  workflow: { title?: string; nodes: number } | null;
  apiGraph: { nodes: number } | null;
}

export interface MediaDetails {
  comfy?: string | null;
  format: string;
  width: number;
  height: number;
  duration?: number;
  frameRate?: number;
  videoCodec?: string;
  audioCodec?: string;
  generation: GenerationDetails | null;
}

export { facetKinds };
export type FacetKind = (typeof facetKinds)[number];

export interface Group {
  id: string;
  kind: "tag" | "collection";
  name: string;
  count: number;
  cover: MediaItem | null;
}
export type MediaFilters = {
  bucket?: string[];
  identity?: string;
  rules?: Rule[];
  tag?: string[];
  collection?: string[];
  rating?: string[];
  favorite?: boolean;
  kind?: MediaItem["kind"];
  prompt: string;
  facets: Partial<Record<FacetKind, string[]>>;
};

export interface FacetOption {
  name: string;
  count: number;
}

export interface GenerationIndexStatus {
  total: number;
  indexed: number;
  withMetadata: number;
  failed: number;
  running: boolean;
}

export const groupFilters = ["tag", "collection", "rating"] as const;
type MediaFiltersPartial = Pick<MediaFilters, (typeof groupFilters)[number]>;
export function readMediaFilters(query: URLSearchParams): MediaFilters {
  const facets: MediaFilters["facets"] = {};
  for (const kind of facetKinds) {
    const values = [...new Set(query.getAll(kind).map((value) => value.trim()))];
    const selected = values.filter((value) => value && value.length <= 512).slice(0, 20);
    if (selected.length) facets[kind] = selected;
  }
  const extra: MediaFiltersPartial = {};
  for (const key of groupFilters) {
    const list = [...new Set(query.getAll(key).filter((v) => v && v.length <= 128))].slice(0, 20);
    if (list.length) extra[key] = list;
  }
  const rules = query
    .getAll("where")
    .slice(0, 20)
    .flatMap((v) => {
      try {
        return [rule(v)];
      } catch {
        return [];
      }
    });
  const type = query.get("type");
  return {
    ...extra,
    ...(query.has("bucket")
      ? { bucket: [...new Set(query.getAll("bucket"))].slice(0, 20).map((s) => s.slice(0, 1200)) }
      : {}),
    ...(query.get("identity") ? { identity: query.get("identity")!.slice(0, 80) } : {}),
    ...(rules.length ? { rules } : {}),
    ...(query.has("favorite", "1") ? { favorite: true } : {}),
    ...(type === "image" || type === "video" ? { kind: type } : {}),
    prompt: (query.get("q") ?? "").trim().slice(0, 240),
    facets,
  };
}

export function writeMediaFilters(query: URLSearchParams, filters: MediaFilters) {
  for (const key of groupFilters) for (const v of filters[key] ?? []) query.append(key, v);
  for (const r of filters.rules ?? []) query.append("where", token(r));
  for (const value of filters.bucket ?? []) query.append("bucket", value);
  if (filters.identity) query.set("identity", filters.identity);
  if (filters.kind) query.set("type", filters.kind);
  if (filters.favorite) query.set("favorite", "1");
  if (filters.prompt) query.set("q", filters.prompt);
  for (const kind of facetKinds) {
    for (const value of filters.facets[kind] ?? []) query.append(kind, value);
  }
}

export function hasMediaFilters(filters: MediaFilters) {
  return Boolean(
    filters.bucket?.length ||
    filters.identity ||
    filters.rules?.length ||
    groupFilters.some((k) => filters[k]?.length) ||
    filters.favorite ||
    filters.kind ||
    filters.prompt ||
    facetKinds.some((kind) => filters.facets[kind]?.length),
  );
}
