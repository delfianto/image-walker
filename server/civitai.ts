import type { GenerationDetails, GenerationModel } from "../shared/library";

const endpoint = "https://civitai.com/api/v1/model-versions/";
const foundCacheMs = 7 * 24 * 60 * 60 * 1000;
const missingCacheMs = 60 * 60 * 1000;
const requestLimit = 4;
const prefetchLimit = 3;
const maxHashes = 24;

export interface CivitaiLink {
  url: string;
  modelId: number;
  versionId: number;
  name: string;
  version: string;
  hash?: string;
}

interface CacheEntry {
  value: CivitaiLink | null;
  expires: number;
}

const hashCache = new Map<string, CacheEntry>();
const versionCache = new Map<number, CacheEntry>();
const pending = new Map<string, Promise<CivitaiLink | null>>();

function lookupEnabled() {
  return process.env.IMAGE_WALKER_CIVITAI_LOOKUP !== "0";
}

function normalizedHash(value: string) {
  const hash = value.trim().replace(/^0x/i, "").toLowerCase();
  return /^[a-f0-9]{10,64}$/.test(hash) ? hash : undefined;
}

function positiveInteger(value: unknown) {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isInteger(number) && number > 0 ? number : undefined;
}

function text(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

function parseLink(value: unknown): CivitaiLink | null {
  if (!value || typeof value !== "object") return null;
  const data = value as {
    id?: unknown;
    modelId?: unknown;
    name?: unknown;
    model?: { name?: unknown };
    files?: Array<{
      primary?: unknown;
      type?: unknown;
      hashes?: { AutoV2?: unknown; SHA256?: unknown };
    }>;
  };
  const modelId = positiveInteger(data.modelId);
  const versionId = positiveInteger(data.id);
  if (!modelId || !versionId) return null;
  const files = Array.isArray(data.files) ? data.files : [];
  const file =
    files.find((entry) => entry.primary === true) ??
    files.find((entry) => entry.type === "Model") ??
    files[0];
  const hash = text(file?.hashes?.AutoV2)
    ? text(file?.hashes?.AutoV2).toUpperCase()
    : text(file?.hashes?.SHA256).slice(0, 10).toUpperCase() || undefined;
  return {
    url: `https://civitai.com/models/${modelId}?modelVersionId=${versionId}`,
    modelId,
    versionId,
    name: text(data.model?.name),
    version: text(data.name),
    ...(hash ? { hash } : {}),
  };
}

async function getJson(path: string) {
  const response = await fetch(endpoint + path, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(6000),
  }).catch(() => null);
  if (!response?.ok) return null;
  return response.json().catch(() => null) as unknown;
}

async function fetchHash(hash: string) {
  return parseLink(await getJson(`by-hash/${encodeURIComponent(hash)}`));
}

async function fetchVersion(versionId: number) {
  return parseLink(await getJson(String(versionId)));
}

async function resolveHash(hash: string) {
  const cached = hashCache.get(hash);
  if (cached && cached.expires > Date.now()) return cached.value;
  const key = `hash:${hash}`;
  let job = pending.get(key);
  if (!job) {
    job = fetchHash(hash).finally(() => pending.delete(key));
    pending.set(key, job);
  }
  const value = await job;
  hashCache.set(hash, { value, expires: Date.now() + (value ? foundCacheMs : missingCacheMs) });
  return value;
}

async function resolveVersion(versionId: number) {
  const cached = versionCache.get(versionId);
  if (cached && cached.expires > Date.now()) return cached.value;
  const key = `version:${versionId}`;
  let job = pending.get(key);
  if (!job) {
    job = fetchVersion(versionId).finally(() => pending.delete(key));
    pending.set(key, job);
  }
  const value = await job;
  versionCache.set(versionId, {
    value,
    expires: Date.now() + (value ? foundCacheMs : missingCacheMs),
  });
  return value;
}

function versionIdFromUrl(url?: string) {
  const match = url?.match(/[?&]modelVersionId=(\d+)/);
  return match ? positiveInteger(match[1]) : undefined;
}

function cachedLink(model: GenerationModel) {
  const versionId = versionIdFromUrl(model.url);
  if (versionId) {
    const cached = versionCache.get(versionId);
    if (cached && cached.expires > Date.now()) return cached.value;
  }
  const hash = model.hash ? normalizedHash(model.hash) : undefined;
  if (hash) {
    const cached = hashCache.get(hash);
    if (cached && cached.expires > Date.now()) return cached.value;
  }
  return undefined;
}

export async function resolveCivitaiHashes(hashes: string[]) {
  if (!lookupEnabled()) return {};
  const unique = [...new Set(hashes.map((hash) => hash.trim()).filter(Boolean))].slice(
    0,
    maxHashes,
  );
  const values = new Map<string, CivitaiLink | null>();
  let next = 0;
  const workers = Array.from({ length: Math.min(requestLimit, unique.length) }, async () => {
    while (next < unique.length) {
      const raw = unique[next++]!;
      const hash = normalizedHash(raw);
      values.set(raw.toLowerCase(), hash ? await resolveHash(hash) : null);
    }
  });
  await Promise.all(workers);
  const result: Record<string, CivitaiLink | null> = {};
  for (const raw of unique) result[raw] = values.get(raw.toLowerCase()) ?? null;
  return result;
}

export function applyCivitaiCache(generation: GenerationDetails) {
  for (const model of generation.models) {
    const link = cachedLink(model);
    if (!link) continue;
    if (link.url) model.url ??= link.url;
    if (link.name) model.linkName = link.name;
    if (link.hash) model.hash ??= link.hash;
  }
}

const prefetchQueue: Array<{ key: string; task: () => Promise<CivitaiLink | null> }> = [];
const prefetchScheduled = new Set<string>();
let prefetchActive = 0;

function pumpPrefetch() {
  while (prefetchActive < prefetchLimit && prefetchQueue.length) {
    const item = prefetchQueue.shift()!;
    prefetchActive++;
    void item
      .task()
      .catch(() => null)
      .finally(() => {
        prefetchActive--;
        prefetchScheduled.delete(item.key);
        pumpPrefetch();
      });
  }
}

function schedulePrefetch(key: string, task: () => Promise<CivitaiLink | null>) {
  if (!lookupEnabled() || prefetchScheduled.has(key)) return;
  prefetchScheduled.add(key);
  prefetchQueue.push({ key, task });
  pumpPrefetch();
}

export function prefetchCivitaiModels(models: GenerationModel[]) {
  for (const model of models) {
    if (cachedLink(model) !== undefined) continue;
    const versionId = versionIdFromUrl(model.url);
    if (versionId) {
      schedulePrefetch(`version:${versionId}`, () => resolveVersion(versionId));
      continue;
    }
    const hash = model.hash ? normalizedHash(model.hash) : undefined;
    if (hash) schedulePrefetch(`hash:${hash}`, () => resolveHash(hash));
  }
}
