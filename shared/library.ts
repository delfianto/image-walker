export type LibraryView = "folders" | "walk" | "wall";

export function readLibraryView(value: string | null): LibraryView {
  return value === "walk" || value === "wall" ? value : "folders";
}

export interface MediaItem {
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
}

export interface LibraryPage {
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
) {
  return `/api/${action}?${new URLSearchParams({ path: item.path, v: `${item.modified}-${item.bytes}` })}`;
}

export interface GenerationModel {
  kind: "Checkpoint" | "Diffusion model" | "Model" | "LoRA" | "Text encoder" | "VAE";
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
  format: string;
  width: number;
  height: number;
  duration?: number;
  frameRate?: number;
  videoCodec?: string;
  audioCodec?: string;
  generation: GenerationDetails | null;
}

export const facetKinds = ["model", "lora", "sampler", "workflow", "source"] as const;
export type FacetKind = (typeof facetKinds)[number];

export type MediaFilters = {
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

export function readMediaFilters(query: URLSearchParams): MediaFilters {
  const facets: MediaFilters["facets"] = {};
  for (const kind of facetKinds) {
    const values = [...new Set(query.getAll(kind).map((value) => value.trim()))];
    const selected = values.filter((value) => value && value.length <= 512).slice(0, 20);
    if (selected.length) facets[kind] = selected;
  }
  const type = query.get("type");
  return {
    ...(query.has("favorite", "1") ? { favorite: true } : {}),
    ...(type === "image" || type === "video" ? { kind: type } : {}),
    prompt: (query.get("q") ?? "").trim().slice(0, 240),
    facets,
  };
}

export function writeMediaFilters(query: URLSearchParams, filters: MediaFilters) {
  if (filters.kind) query.set("type", filters.kind);
  if (filters.favorite) query.set("favorite", "1");
  if (filters.prompt) query.set("q", filters.prompt);
  for (const kind of facetKinds) {
    for (const value of filters.facets[kind] ?? []) query.append(kind, value);
  }
}

export function hasMediaFilters(filters: MediaFilters) {
  return Boolean(
    filters.favorite ||
    filters.kind ||
    filters.prompt ||
    facetKinds.some((kind) => filters.facets[kind]?.length),
  );
}
