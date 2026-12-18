import type { Stats } from "node:fs";
import { stat } from "node:fs/promises";
import { dirname } from "node:path";
import { parse } from "exifr";
import sharp from "sharp";
import type { MediaDetails, MediaItem } from "../shared/library";
import { albumMetadata, applyAlbum } from "./albums";
import { applyCivitaiCache, prefetchCivitaiModels } from "./civitai";
import { interpretGeneration, jsonObject, type EmbeddedGeneration } from "./generation";
import { enrichGeneration } from "./models";
import { probeVideo } from "./video";

const maxFieldLength = 4 * 1024 * 1024;
const maxCachedLength = 256 * 1024;
const cacheEntries = 24;
const keys = ["prompt", "workflow", "parameters"] as const;

interface Inspection {
  details: MediaDetails;
  embedded: EmbeddedGeneration;
}

function decodeExif(value: unknown) {
  if (typeof value === "string") return value.trim();
  if (!(value instanceof Uint8Array)) return "";
  const bytes = Buffer.from(value);
  const prefix = bytes.subarray(0, 8).toString("ascii");
  if (prefix === "UNICODE\0") {
    const content = bytes.subarray(8);
    const bigEndian = content[0] === 0xfe || content[0] === 0;
    return new TextDecoder(bigEndian ? "utf-16be" : "utf-16le")
      .decode(content)
      .replace(/\0+$/, "")
      .trim();
  }
  const content = prefix.startsWith("ASCII") ? bytes.subarray(8) : bytes;
  return content
    .toString("utf8")
    .replace(/^\0+|\0+$/g, "")
    .trim();
}

async function interpretAndEnrich(embedded: EmbeddedGeneration, name: string, file: string) {
  const parsed = interpretGeneration(embedded, name);
  const hasBase = parsed?.models.some((m) =>
    ["Checkpoint", "Diffusion model", "Model"].includes(m.kind),
  );
  const generation = applyAlbum(parsed, await albumMetadata(dirname(file)));
  if (!generation) return null;
  if (!hasBase) for (const m of generation.models) if (m.kind === "Checkpoint") m.album = true;
  await enrichGeneration(generation);
  applyCivitaiCache(generation);
  prefetchCivitaiModels(generation.models);
  return generation;
}

async function inspectImage(file: string, name: string): Promise<Inspection> {
  const metadata = await sharp(file).metadata();
  const embedded: EmbeddedGeneration = {};
  for (const comment of metadata.comments ?? []) {
    const key = keys.find((key) => key === comment.keyword.toLowerCase());
    if (key && comment.text.length <= maxFieldLength) embedded[key] = comment.text;
  }

  if (metadata.exif && keys.some((key) => !embedded[key])) {
    // Sharp includes the JPEG "Exif\0\0" marker; exifr expects the TIFF payload after it.
    const exif =
      metadata.exif.subarray(0, 6).toString("latin1") === "Exif\u0000\u0000"
        ? metadata.exif.subarray(6)
        : metadata.exif;
    const tags: Record<string, unknown> | undefined = await parse(exif, {
      pick: ["Make", "Model", "ImageDescription", "UserComment"],
      reviveValues: false,
    }).catch(() => undefined);
    for (const [tag, raw] of Object.entries(tags ?? {})) {
      const value = decodeExif(raw);
      if (!value || value.length > maxFieldLength) continue;
      const prefixed = /^(prompt|workflow|parameters):\s*/i.exec(value);
      const key = keys.find((key) => key === prefixed?.[1]?.toLowerCase());
      if (key && prefixed && !embedded[key]) embedded[key] = value.slice(prefixed[0].length);
      else if (
        !prefixed &&
        /^(usercomment|imagedescription)$/i.test(tag) &&
        /(?:^|\n)Steps:/im.test(value) &&
        !embedded.parameters
      ) {
        embedded.parameters = value;
      }
    }
  }

  const generation = await interpretAndEnrich(embedded, name, file);
  return {
    details: {
      format:
        metadata.format === "heif" && metadata.compression === "av1" ? "avif" : metadata.format,
      width: metadata.autoOrient.width,
      height: metadata.autoOrient.height,
      generation,
    },
    embedded,
  };
}

export function videoGenerationFields(tags: Record<string, string>) {
  const embedded: EmbeddedGeneration = {};
  const rawJson = (JSON as typeof JSON & { rawJSON(source: string): unknown }).rawJSON;
  const comment = tags.comment && tags.comment.length <= maxFieldLength ? tags.comment : undefined;
  // Some ComfyUI exporters wrap the prompt and workflow together in a comment tag.
  const wrapper = jsonObject(comment, rawJson);
  for (const key of keys) {
    const value = tags[key] ?? wrapper?.[key];
    const field =
      typeof value === "string"
        ? value
        : value && typeof value === "object"
          ? JSON.stringify(value)
          : undefined;
    if (field?.trim() && field.length <= maxFieldLength) embedded[key] = field;
  }
  if (!embedded.parameters && comment && /(?:^|\n)Steps:/im.test(comment))
    embedded.parameters = comment;
  const prompt = embedded.prompt?.trim();
  if (prompt?.startsWith('"')) {
    try {
      const value: unknown = JSON.parse(prompt);
      if (typeof value === "string") embedded.textPrompt = value.trim() || undefined;
    } catch {
      // Ignore an incomplete quoted value.
    }
  } else if (prompt && !prompt.startsWith("{") && !prompt.startsWith("[")) {
    embedded.textPrompt = prompt;
  }
  return embedded;
}

async function inspectVideo(file: string, name: string): Promise<Inspection> {
  const { tags, ...properties } = await probeVideo(file);
  const embedded = videoGenerationFields(tags);
  const generation = await interpretAndEnrich(embedded, name, file);
  return {
    details: { ...properties, generation },
    embedded,
  };
}

const cache = new Map<string, Inspection>();
const pending = new Map<string, Promise<Inspection>>();

export function mediaVersion({ dev, ino, size, mtimeMs, ctimeMs }: Stats) {
  return JSON.stringify([dev, ino, size, mtimeMs, ctimeMs]);
}

export async function mediaInspection(
  file: string,
  name: string,
  kind: MediaItem["kind"],
  version?: string,
) {
  const key = file + (version ?? mediaVersion(await stat(file)));
  const cached = cache.get(key);
  if (cached) {
    cache.delete(key);
    cache.set(key, cached);
    if (cached.details.generation) {
      applyCivitaiCache(cached.details.generation);
      prefetchCivitaiModels(cached.details.generation.models);
    }
    return cached;
  }
  let job = pending.get(key);
  if (!job) {
    const inspect = kind === "video" ? inspectVideo : inspectImage;
    job = inspect(file, name)
      .then((inspection) => {
        const length = Object.values(inspection.embedded).reduce(
          (size, value) => size + value.length,
          0,
        );
        if (length <= maxCachedLength) {
          cache.set(key, inspection);
          if (cache.size > cacheEntries) {
            const oldest = cache.keys().next().value;
            if (oldest) cache.delete(oldest);
          }
        }
        return inspection;
      })
      .finally(() => pending.delete(key));
    pending.set(key, job);
  }
  const inspection = await job;
  if (inspection.details.generation) {
    applyCivitaiCache(inspection.details.generation);
    prefetchCivitaiModels(inspection.details.generation.models);
  }
  return inspection;
}
