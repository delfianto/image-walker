import type { ComfyDevice, ComfyStatus, SafetensorsInfo } from "../shared/library";
import { LibraryError } from "./library";

export function destination(config = process.env.IMAGE_WALKER_COMFYUI) {
  if (!config) return null;
  try {
    const url = new URL(config);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    )
      return null;
    return url.origin;
  } catch {
    return null;
  }
}

export async function transfer(raw: string, target: string) {
  if (Buffer.byteLength(raw) > 4 * 1024 * 1024)
    throw new LibraryError("Workflow exceeds 4 MiB. Download it instead.", 413);
  let workflow;
  try {
    workflow = JSON.parse(raw);
  } catch {
    workflow = null;
  }
  if (!Array.isArray(workflow?.nodes))
    throw new LibraryError("Only an editable workflow can be transferred.", 400);
  const name = "workflows/image-walker-" + crypto.randomUUID() + ".json";
  const endpoint = new URL("/userdata/" + encodeURIComponent(name) + "?overwrite=false", target);
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers: { "Content-Type": "application/json" },
      body: raw,
    });
    if (response.status === 404 || response.status === 405)
      throw new LibraryError(
        "This ComfyUI server does not support import. Download the workflow instead.",
        502,
      );
    const file = await response.json();
    if (!response.ok || typeof file !== "string" || file.replaceAll("\\", "/") !== name)
      throw new Error();
    return { name };
  } catch (e) {
    if (e instanceof LibraryError) throw e;
    throw new LibraryError(
      "Transfer unconfirmed. Check ComfyUI workflows before trying again.",
      502,
    );
  }
}

const statusTtlMs = 12_000;
const modelsTtlMs = 30_000;

let cachedStatus: { target: string; expires: number; value: ComfyStatus } | undefined;
const pendingStatus = new Map<string, Promise<ComfyStatus>>();

let cachedModels:
  | { target: string; expires: number; value: Map<string, string[]> | null }
  | undefined;
const pendingModels = new Map<string, Promise<Map<string, string[]> | null>>();

function cleanDeviceName(raw: unknown) {
  if (typeof raw !== "string") return "GPU";
  return raw
    .replace(/^cuda:\d+\s*/i, "")
    .replace(/\s*:\s*cudaMallocAsync$/i, "")
    .trim();
}

export async function comfyStatus(target = destination(), force = false): Promise<ComfyStatus> {
  if (!target) return { configured: false, online: false, url: null };
  if (
    !force &&
    cachedStatus &&
    cachedStatus.target === target &&
    cachedStatus.expires > Date.now()
  ) {
    return cachedStatus.value;
  }
  const pending = pendingStatus.get(target);
  if (pending) return pending;

  const job = (async (): Promise<ComfyStatus> => {
    try {
      const response = await fetch(new URL("/system_stats", target), {
        redirect: "error",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(2500),
      });
      if (!response.ok) return { configured: true, online: false, url: target };
      const data = (await response.json()) as {
        system?: { comfyui_version?: unknown };
        devices?: Array<{ name?: unknown; vram_total?: unknown; vram_free?: unknown }>;
      };
      const version =
        typeof data?.system?.comfyui_version === "string" ? data.system.comfyui_version : undefined;
      const devices: ComfyDevice[] = Array.isArray(data?.devices)
        ? data.devices.map((device) => ({
            name: cleanDeviceName(device?.name),
            vramTotal: Number(device?.vram_total) || 0,
            vramFree: Number(device?.vram_free) || 0,
          }))
        : [];
      return {
        configured: true,
        online: true,
        url: target,
        ...(version ? { version } : {}),
        ...(devices.length ? { devices } : {}),
      };
    } catch {
      return { configured: true, online: false, url: target };
    }
  })();

  pendingStatus.set(target, job);
  const value = await job.finally(() => pendingStatus.delete(target));
  cachedStatus = { target, expires: Date.now() + statusTtlMs, value };
  return value;
}

const watchedComfyFolders = [
  "checkpoints",
  "diffusion_models",
  "unet",
  "unet_gguf",
  "loras",
  "embeddings",
  "controlnet",
  "upscale_models",
  "ultralytics",
  "vae",
  "text_encoders",
  "clip",
  "clip_vision",
  "clip_gguf",
];

export async function comfyInstalledModels(
  target = destination(),
  force = false,
): Promise<Map<string, string[]> | null> {
  if (!target) return null;
  if (
    !force &&
    cachedModels &&
    cachedModels.target === target &&
    cachedModels.expires > Date.now()
  ) {
    return cachedModels.value;
  }
  const pending = pendingModels.get(target);
  if (pending) return pending;

  const job = (async (): Promise<Map<string, string[]> | null> => {
    try {
      const rootResponse = await fetch(new URL("/models", target), {
        redirect: "error",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(3000),
      });
      if (!rootResponse.ok) return null;
      const categories = await rootResponse.json();
      if (!Array.isArray(categories)) return null;
      const available = new Set(categories.filter((c): c is string => typeof c === "string"));
      const activeFolders = watchedComfyFolders.filter((f) => available.has(f));

      const entries = await Promise.all(
        activeFolders.map(async (folder) => {
          try {
            const res = await fetch(new URL(`/models/${encodeURIComponent(folder)}`, target), {
              redirect: "error",
              headers: { Accept: "application/json" },
              signal: AbortSignal.timeout(4000),
            });
            if (!res.ok) return [folder, []] as const;
            const files = await res.json();
            if (!Array.isArray(files)) return [folder, []] as const;
            return [
              folder,
              files
                .filter(
                  (f): f is string => typeof f === "string" && f.length > 0 && f.length <= 512,
                )
                .map((f) => f.replaceAll("\\", "/").replace(/^\/+/, "")),
            ] as const;
          } catch {
            return [folder, []] as const;
          }
        }),
      );
      return new Map(entries.map(([folder, list]) => [folder, [...list]]));
    } catch {
      return null;
    }
  })();

  pendingModels.set(target, job);
  const value = await job.finally(() => pendingModels.delete(target));
  cachedModels = { target, expires: Date.now() + modelsTtlMs, value };
  return value;
}

function scalarString(value: unknown) {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

function parseSoftwareField(raw: string | undefined) {
  if (!raw) return undefined;
  if (raw.startsWith("{")) {
    try {
      const parsed = JSON.parse(raw) as { name?: unknown; version?: unknown };
      const name = scalarString(parsed?.name);
      const version = scalarString(parsed?.version);
      if (name) return version ? `${name} ${version}` : name;
    } catch {
      // Keep plain string below.
    }
  }
  return raw.slice(0, 120);
}

function parseTagFrequency(raw: string | undefined): { tag: string; count: number }[] {
  if (!raw || raw.length > 512 * 1024) return [];
  try {
    const outer = JSON.parse(raw) as Record<string, unknown>;
    if (!outer || typeof outer !== "object") return [];
    const totals = new Map<string, number>();
    for (const dataset of Object.values(outer)) {
      if (!dataset || typeof dataset !== "object") continue;
      for (const [rawTag, rawCount] of Object.entries(dataset as Record<string, unknown>)) {
        const tag = rawTag.trim();
        const count = Number(rawCount);
        if (!tag || tag.length > 120 || !Number.isFinite(count) || count <= 0) continue;
        totals.set(tag, (totals.get(tag) ?? 0) + count);
      }
    }
    return [...totals.entries()]
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
      .slice(0, 32);
  } catch {
    return [];
  }
}

export function parseSafetensorsMetadata(
  meta: Record<string, unknown>,
  source: "comfy" | "local",
): SafetensorsInfo {
  const str = (key: string) => scalarString(meta[key]);
  const raw: Record<string, string> = {};
  for (const [key, value] of Object.entries(meta).slice(0, 80)) {
    const text = scalarString(value);
    if (text && key !== "ss_tag_frequency" && key !== "ss_bucket_info") {
      raw[key] = text.slice(0, 500);
    }
  }

  const architecture = str("modelspec.architecture") ?? str("ss_base_model_version");
  const title = str("modelspec.title") ?? str("name") ?? str("ss_output_name");
  const resolution = str("modelspec.resolution") ?? str("ss_resolution");
  const rank = str("ss_network_dim");
  const alpha = str("ss_network_alpha");
  const precision = str("ss_mixed_precision") ?? str("modelspec.prediction_type");
  const baseModelName = str("ss_sd_model_name");
  const steps = str("ss_steps") ?? str("ss_max_train_steps");
  const epochs = str("ss_epoch") ?? str("ss_num_epochs");
  const trainImages = str("ss_num_train_images");
  const software = parseSoftwareField(str("software"));
  const autoV3Hash = str("sshs_model_hash");
  const topTags = parseTagFrequency(str("ss_tag_frequency"));

  return {
    source,
    ...(architecture ? { architecture } : {}),
    ...(title ? { title } : {}),
    ...(resolution ? { resolution } : {}),
    ...(rank ? { rank } : {}),
    ...(alpha ? { alpha } : {}),
    ...(precision ? { precision } : {}),
    ...(baseModelName ? { baseModelName } : {}),
    ...(steps ? { steps } : {}),
    ...(epochs ? { epochs } : {}),
    ...(trainImages ? { trainImages } : {}),
    ...(software ? { software } : {}),
    ...(autoV3Hash ? { autoV3Hash } : {}),
    topTags,
    raw,
  };
}

export async function comfyViewMetadata(
  folder: string,
  filename: string,
  target = destination(),
): Promise<SafetensorsInfo | null> {
  if (!target || !/^[a-z0-9_]+$/i.test(folder) || !filename) return null;
  const endpoint = new URL(`/view_metadata/${encodeURIComponent(folder)}`, target);
  endpoint.searchParams.set("filename", filename);
  try {
    const response = await fetch(endpoint, {
      redirect: "error",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return null;
    const data = await response.json();
    if (!data || typeof data !== "object" || Array.isArray(data) || !Object.keys(data).length) {
      return null;
    }
    return parseSafetensorsMetadata(data as Record<string, unknown>, "comfy");
  } catch {
    return null;
  }
}

export async function comfyRemotePreview(
  folder: string,
  filename: string,
  target = destination(),
): Promise<{ bytes: ArrayBuffer; contentType: string } | null> {
  if (!target || !/^[a-z0-9_]+$/i.test(folder) || !filename) return null;
  const clean = filename.replaceAll("\\", "/").replace(/^\/+/, "");
  if (!clean || clean.split("/").some((p) => !p || p === "." || p === "..")) return null;
  const encodedPath = clean.split("/").map(encodeURIComponent).join("/");
  const endpoint = new URL(
    `/experiment/models/preview/${encodeURIComponent(folder)}/0/${encodedPath}`,
    target,
  );
  try {
    const response = await fetch(endpoint, {
      redirect: "error",
      signal: AbortSignal.timeout(4000),
    });
    const contentType = response.headers.get("content-type") ?? "";
    if (!response.ok || !contentType.startsWith("image/")) return null;
    const buffer = await response.arrayBuffer();
    if (!buffer.byteLength || buffer.byteLength > 10 * 1024 * 1024) return null;
    return { bytes: buffer, contentType };
  } catch {
    return null;
  }
}
