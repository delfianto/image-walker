import type { Database } from "bun:sqlite";
import { readGalleryLocation } from "../shared/gallery-route";
import {
  normalizeModelStem,
  type CatalogModel,
  type MediaItem,
  type ModelKind,
  type ModelsCatalogResponse,
} from "../shared/library";
import { comfyInstalledModels, comfyStatus } from "./comfy";
import { mediaPredicate } from "./generation-index";
import {
  comfyFolderKinds,
  computeModelIdentity,
  localModelCatalog,
  matchCatalogModel,
  normalizeBaseModel,
} from "./models";

export function scope(input: Record<string, unknown>, stripIdentity = false) {
  const { folder, filters } = readGalleryLocation(
    new URL(typeof input.href === "string" ? input.href : "/", "http://localhost"),
  );
  const effective = stripIdentity ? { ...filters, identity: undefined } : filters;
  return mediaPredicate(folder, true, effective);
}

export function models(db: Database, input: Record<string, unknown>) {
  const { sql, values } = scope(input, true);
  const base = `FROM media JOIN indexed_models im ON im.media_path=media.path WHERE ${sql}`;
  if (typeof input.identity === "string") {
    return db
      .query(`SELECT v.kind,v.name,count(DISTINCT media.path) amount
 FROM media JOIN indexed_models im ON im.media_path=media.path
 JOIN generation_media_values mv ON mv.media_path=media.path
 JOIN generation_values v ON v.id=mv.value_id
 WHERE ${sql} AND im.identity=$identity AND v.kind IN ('model','lora','sampler') AND lower(v.name)<>lower(im.name)
 GROUP BY v.kind,v.name ORDER BY amount DESC,v.name LIMIT 24`)
      .all({ ...values, identity: input.identity });
  }
  const offset = Number.isInteger(input.offset) ? Number(input.offset) : 0;
  return db
    .query(`WITH matches AS (
 SELECT im.*,media.modified,media.path,media.bytes,media.name AS filename,media.kind AS mediaKind,
 row_number() OVER(PARTITION BY im.identity ORDER BY media.modified DESC,media.path) AS position,
 count(*) OVER(PARTITION BY im.identity) AS amount,sum(im.album) OVER(PARTITION BY im.identity) AS inferred
 ${base}
 ) SELECT * FROM matches WHERE position=1 AND ($kind='' OR model_kind=$kind)
 AND instr(lower(name||' '||coalesce(link_name,'')||' '||coalesce(version,'')),lower($search))>0 ORDER BY amount DESC,identity LIMIT 25 OFFSET $offset`)
    .all({
      ...values,
      kind: String(input.kind ?? ""),
      search: String(input.search ?? "").slice(0, 240),
      offset,
    });
}

function prettifyName(raw: string) {
  const clean = raw.replaceAll("\\", "/").replace(/\.(?:safetensors|ckpt|pt|pth|bin|gguf)$/i, "");
  return clean.split("/").at(-1) || clean;
}

function detectProvider(url?: string | null): "civitai" | "huggingface" | "other" | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (
      host === "civitai.com" ||
      host.endsWith(".civitai.com") ||
      host === "civitai.red" ||
      host.endsWith(".civitai.red")
    ) {
      return "civitai";
    }
    if (host === "huggingface.co" || host.endsWith(".huggingface.co")) return "huggingface";
    return "other";
  } catch {
    return null;
  }
}

interface ScopedUsageRow {
  identity: string;
  model_kind: ModelKind;
  name: string;
  version: string | null;
  hash: string | null;
  url: string | null;
  triggers: string;
  link_name: string | null;
  base_model: string | null;
  amount: number;
  inferred: number;
  modified: number;
  path: string;
  mediaName: string;
  folder: string;
  mediaKind: MediaItem["kind"];
  bytes: number;
}

const kindOrder: ModelKind[] = [
  "Checkpoint",
  "Diffusion model",
  "LoRA",
  "Embedding",
  "ControlNet",
  "Upscaler",
  "Model",
  "VAE",
  "Text encoder",
  "Detector",
];

export async function catalogModels(
  db: Database,
  input: Record<string, unknown>,
): Promise<ModelsCatalogResponse> {
  const force = Boolean(input.refresh);
  const [localCatalog, comfy, comfyMap] = await Promise.all([
    localModelCatalog(undefined, force),
    comfyStatus(undefined, force),
    comfyInstalledModels(undefined, force),
  ]);

  const comfySets = new Map<string, Map<string, string>>();
  if (comfyMap) {
    for (const [folder, list] of comfyMap.entries()) {
      const normalized = new Map<string, string>();
      for (const file of list) {
        normalized.set(file.toLowerCase(), file);
      }
      comfySets.set(folder, normalized);
    }
  }

  const { sql, values } = scope(input, true);
  const scopedRows = db
    .query<ScopedUsageRow, Record<string, string | number | null>>(`
      WITH matches AS (
        SELECT
          im.identity,
          im.model_kind,
          im.name,
          im.version,
          im.hash,
          im.url,
          im.triggers,
          im.link_name,
          im.base_model,
          media.modified,
          media.path,
          media.name AS mediaName,
          media.folder,
          media.kind AS mediaKind,
          media.bytes,
          row_number() OVER (PARTITION BY im.identity ORDER BY media.modified DESC, media.path) AS position,
          count(*) OVER (PARTITION BY im.identity) AS amount,
          sum(im.album) OVER (PARTITION BY im.identity) AS inferred
        FROM media
        JOIN indexed_models im ON im.media_path = media.path
        WHERE ${sql}
      )
      SELECT
        identity, model_kind, name, version, hash, url, triggers, link_name, base_model,
        amount, inferred, modified, path, mediaName, folder, mediaKind, bytes
      FROM matches
      WHERE position = 1
    `)
    .all(values);

  const totalCounts = new Map<string, number>();
  for (const row of db
    .query<{ identity: string; total: number }, []>(
      "SELECT identity, count(DISTINCT media_path) AS total FROM indexed_models GROUP BY identity",
    )
    .all()) {
    totalCounts.set(row.identity, row.total);
  }

  const byIdentity = new Map<string, CatalogModel>();
  const claimedComfy = new Set<string>();

  for (const entry of localCatalog.entries) {
    const comfyFile = comfySets.get(entry.comfyFolder)?.get(entry.relativeFile.toLowerCase());
    if (comfyFile) claimedComfy.add(`${entry.comfyFolder}:${comfyFile.toLowerCase()}`);

    const existing = byIdentity.get(entry.identity);
    if (existing) {
      existing.onDisk = true;
      existing.installed = true;
      existing.inComfy ||= Boolean(comfyFile);
      existing.hasPreview ||= entry.hasPreview;
      continue;
    }

    const sidecar = entry.sidecar;
    const url = sidecar?.url ?? null;
    byIdentity.set(entry.identity, {
      identity: entry.identity,
      kind: entry.kind,
      name: entry.stemPath,
      displayName: sidecar?.name ?? prettifyName(entry.relativeFile),
      filename: entry.relativeFile,
      comfyFolder: entry.comfyFolder,
      version: sidecar?.version ?? null,
      baseModel: entry.baseModel ?? null,
      hash: sidecar?.hash ?? null,
      sha256: sidecar?.sha256 ?? null,
      url,
      provider: sidecar?.provider ?? detectProvider(url),
      triggers: sidecar?.triggers ?? [],
      tags: sidecar?.tags ?? [],
      notes: sidecar?.notes ?? null,
      bytes: entry.bytes,
      fileModified: entry.modified,
      installed: true,
      onDisk: true,
      inComfy: Boolean(comfyFile),
      hasPreview: entry.hasPreview,
      cover: null,
      amount: 0,
      totalAmount: totalCounts.get(entry.identity) ?? 0,
      inferred: 0,
      lastUsed: null,
    });
  }

  if (comfyMap) {
    const folderToKind = new Map<string, ModelKind>(comfyFolderKinds);
    for (const [folder, files] of comfyMap.entries()) {
      const kind = folderToKind.get(folder);
      if (!kind) continue;
      for (const relFile of files) {
        if (claimedComfy.has(`${folder}:${relFile.toLowerCase()}`)) continue;
        const stemPath = normalizeModelStem(relFile);
        const identity = computeModelIdentity(kind, stemPath);
        const existing = byIdentity.get(identity);
        if (existing) {
          existing.inComfy = true;
          existing.installed = true;
          existing.comfyFolder ??= folder;
          existing.filename ??= relFile;
          continue;
        }
        byIdentity.set(identity, {
          identity,
          kind,
          name: stemPath,
          displayName: prettifyName(relFile),
          filename: relFile,
          comfyFolder: folder,
          version: null,
          baseModel: normalizeBaseModel(undefined, relFile) ?? null,
          hash: null,
          sha256: null,
          url: null,
          provider: null,
          triggers: [],
          tags: [],
          notes: null,
          bytes: null,
          fileModified: null,
          installed: true,
          onDisk: false,
          inComfy: true,
          hasPreview: false,
          cover: null,
          amount: 0,
          totalAmount: totalCounts.get(identity) ?? 0,
          inferred: 0,
          lastUsed: null,
        });
      }
    }
  }

  for (const row of scopedRows) {
    const cover: MediaItem = {
      path: row.path,
      name: row.mediaName,
      folder: row.folder,
      kind: row.mediaKind,
      modified: row.modified,
      bytes: row.bytes,
    };
    let target = byIdentity.get(row.identity);
    if (!target) {
      const diskMatch = matchCatalogModel(localCatalog, {
        kind: row.model_kind,
        name: row.name,
        hash: row.hash,
        url: row.url,
      });
      const candidate = diskMatch ? byIdentity.get(diskMatch.identity) : undefined;
      // Only attach directly when the card does not already represent a different gallery identity,
      // so clicking "View N items" always reproduces the exact SQLite identity count.
      if (candidate && candidate.amount === 0) {
        byIdentity.delete(candidate.identity);
        candidate.identity = row.identity;
        candidate.totalAmount = totalCounts.get(row.identity) ?? row.amount;
        byIdentity.set(row.identity, candidate);
        target = candidate;
      }
    }

    if (target) {
      target.amount = row.amount;
      target.totalAmount = Math.max(
        target.totalAmount,
        totalCounts.get(row.identity) ?? row.amount,
      );
      target.inferred = row.inferred;
      target.lastUsed = row.modified;
      target.cover ??= cover;
      if (row.link_name && target.displayName === prettifyName(target.filename ?? target.name)) {
        target.displayName = row.link_name;
      }
      target.version ??= row.version;
      target.baseModel ??= normalizeBaseModel(row.base_model, row.name) ?? null;
      target.hash ??= row.hash;
      if (!target.url && row.url) {
        target.url = row.url;
        target.provider = detectProvider(row.url);
      }
      if (!target.triggers.length && row.triggers !== "[]") {
        try {
          target.triggers = JSON.parse(row.triggers);
        } catch {
          // Ignore malformed JSON.
        }
      }
      continue;
    }

    let triggers: string[] = [];
    if (row.triggers && row.triggers !== "[]") {
      try {
        triggers = JSON.parse(row.triggers);
      } catch {
        triggers = [];
      }
    }
    const cleanName = row.name.replaceAll("\\", "/");
    byIdentity.set(row.identity, {
      identity: row.identity,
      kind: row.model_kind,
      name: cleanName,
      displayName: row.link_name ?? prettifyName(cleanName),
      filename: null,
      comfyFolder: null,
      version: row.version,
      baseModel: normalizeBaseModel(row.base_model, cleanName) ?? null,
      hash: row.hash,
      sha256: null,
      url: row.url,
      provider: detectProvider(row.url),
      triggers,
      tags: [],
      notes: null,
      bytes: null,
      fileModified: null,
      installed: false,
      onDisk: false,
      inComfy: false,
      hasPreview: false,
      cover,
      amount: row.amount,
      totalAmount: totalCounts.get(row.identity) ?? row.amount,
      inferred: row.inferred,
      lastUsed: row.modified,
    });
  }

  const allModels = [...byIdentity.values()];
  const archCounts = new Map<string, number>();
  const presentKinds = new Set<ModelKind>();
  let installed = 0;
  let used = 0;
  let missing = 0;

  for (const m of allModels) {
    presentKinds.add(m.kind);
    if (m.baseModel) archCounts.set(m.baseModel, (archCounts.get(m.baseModel) ?? 0) + 1);
    if (m.installed) installed++;
    if (m.amount > 0) used++;
    if (!m.installed && m.amount > 0) missing++;
  }

  const architectures = [...archCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([arch]) => arch);

  const kinds = kindOrder.filter((k) => presentKinds.has(k));

  return {
    comfy,
    models: allModels,
    architectures,
    kinds,
    counts: {
      all: allModels.length,
      installed,
      used,
      missing,
    },
  };
}
