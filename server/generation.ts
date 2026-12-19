import type {
  GenerationDetails,
  GenerationModel,
  GenerationSetting,
  SamplingPass,
} from "../shared/library";

type RecordValue = Record<string, unknown>;
type Node = { type: string; inputs: RecordValue; title?: string };

export type EmbeddedGeneration = Partial<
  Record<"prompt" | "workflow" | "parameters" | "textPrompt", string>
>;

const object = (value: unknown): RecordValue | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as RecordValue) : undefined;
const text = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;
const unique = (strings: string[]) => [...new Set(strings)];
const scalar = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? String(value) : text(value);

const parseJson = JSON.parse as (
  input: string,
  reviver: (key: string, value: unknown, context?: { source?: string }) => unknown,
) => unknown;
export function jsonObject(raw?: string, unsafeInteger = (literal: string): unknown => literal) {
  if (!raw) return undefined;
  try {
    return object(
      parseJson(raw, (_key, value, context) => {
        // ComfyUI seeds can be 64-bit integers. Keep the literal when JS loses precision.
        const literal = context?.source;
        return typeof value === "number" &&
          !Number.isSafeInteger(value) &&
          literal &&
          /^-?\d+$/.test(literal)
          ? unsafeInteger(literal)
          : value;
      }),
    );
  } catch {
    return undefined;
  }
}

const roles = new Map<string, GenerationModel["kind"]>([
  ["ckpt_name", "Checkpoint"],
  ["checkpoint_name", "Checkpoint"],
  ["unet_name", "Diffusion model"],
  ["diffusion_model", "Diffusion model"],
  ["model_name", "Model"],
  ["lora_name", "LoRA"],
  ["control_net_name", "ControlNet"],
  ["clip_name", "Text encoder"],
  ["clip_name1", "Text encoder"],
  ["clip_name2", "Text encoder"],
  ["clip_name3", "Text encoder"],
  ["vae_name", "VAE"],
]);

function classifyModelRole(nodeType: string, key: string): GenerationModel["kind"] | undefined {
  const base = roles.get(key);
  if (!base) return undefined;
  if (key === "model_name") {
    if (/upscale/i.test(nodeType)) return "Upscaler";
    if (/detector|ultralytics|\bsam\b|segm|bbox/i.test(nodeType)) return "Detector";
  }
  return base;
}

const samplingFields = [
  ["Seed", ["seed", "noise_seed"]],
  ["Steps", ["steps", "steps_total"]],
  ["Sampler", ["sampler_name"]],
  ["Scheduler", ["scheduler"]],
  ["CFG", ["cfg", "cfg_scale"]],
  ["Denoise", ["denoise", "denoising_strength"]],
  ["Start step", ["start_at_step"]],
  ["End step", ["end_at_step"]],
] as const;

function modelList(nodes: Map<string, Node>, ids: string[], prompts: string[]) {
  const result = new Map<string, GenerationModel>();
  function add(kind: GenerationModel["kind"], name: string, strength?: string) {
    const key = JSON.stringify([kind, name, strength]);
    result.set(key, { kind, name, strength });
  }

  for (const id of ids) {
    const node = nodes.get(id);
    if (!node) continue;
    for (const [key, value] of Object.entries(node.inputs)) {
      const name = text(value);
      const kind = classifyModelRole(node.type, key);
      if (kind && name && !/^(none|disabled)$/i.test(name)) {
        add(kind, name, kind === "LoRA" ? scalar(node.inputs.strength_model) : undefined);
      }
      if (!/^lora_\d+$/.test(key)) continue;
      const lora = object(value);
      const loraName = text(lora?.lora);
      if (loraName && lora?.on !== false) add("LoRA", loraName, scalar(lora?.strength));
    }
  }
  for (const block of prompts) {
    for (const match of block.matchAll(/\bembedding:([^\s,()[\]<>:]+)/gi)) {
      const name = match[1]?.trim();
      if (name) add("Embedding", name);
    }
  }
  return [...result.values()];
}

function comfyGeneration(
  graph: RecordValue | undefined,
  workflow: RecordValue | undefined,
  filename: string,
) {
  const nodes = new Map<string, Node>();
  for (const [id, raw] of Object.entries(graph ?? {})) {
    const entry = object(raw);
    const type = text(entry?.class_type);
    const inputs = object(entry?.inputs);
    if (type && inputs) nodes.set(id, { type, inputs, title: text(object(entry?._meta)?.title) });
  }

  function link(value: unknown) {
    if (!Array.isArray(value) || value.length !== 2 || !Number.isInteger(value[1]))
      return undefined;
    const id = typeof value[0] === "string" || typeof value[0] === "number" ? String(value[0]) : "";
    return nodes.has(id) ? id : undefined;
  }

  function upstream(initial: string[]) {
    const found = new Set<string>();
    const queue = [...initial];
    for (const id of queue) {
      if (found.has(id)) continue;
      found.add(id);
      for (const value of Object.values(nodes.get(id)?.inputs ?? {})) {
        const dependency = link(value);
        if (dependency && !found.has(dependency)) queue.push(dependency);
      }
    }
    return [...found];
  }

  const outputNodes = [...nodes].filter(
    ([, node]) =>
      /save|vhs_videocombine/i.test(node.type) &&
      ["images", "image", "video"].some((key) => link(node.inputs[key])),
  );
  const outputName = filename.split(/[\\/]/).at(-1) ?? filename;
  const matchingOutputs = outputNodes.filter(([, node]) => {
    const prefix = text(node.inputs.filename_prefix)?.split(/[\\/]/).at(-1);
    return prefix && (outputName.startsWith(prefix + "_") || outputName.startsWith(prefix + "-"));
  });
  const output =
    outputNodes.length === 1
      ? outputNodes[0]
      : matchingOutputs.length === 1
        ? matchingOutputs[0]
        : undefined;
  const candidates = output ? upstream([output[0]]) : [...nodes.keys()];

  function collectText(initial: unknown) {
    const values = [initial];
    const visited = new Set<string>();
    const prompts: string[] = [];
    for (const value of values) {
      const literal = text(value);
      if (literal) {
        prompts.push(literal);
        continue;
      }
      const id = link(value);
      if (!id || visited.has(id)) continue;
      visited.add(id);
      const node = nodes.get(id);
      if (!node || /text.?generat|\bllm\b|interrogate/i.test(node.type)) continue;
      for (const [key, next] of Object.entries(node.inputs)) {
        if (
          /^(text\w*|string\w*|prompt\w*|positive|negative|conditioning\w*|clip_[lg]|t5xxl|wildcard_text|populated_text)$/i.test(
            key,
          )
        ) {
          values.push(next);
        }
      }
    }
    return unique(prompts);
  }

  function resolveSetting(value: unknown, key: string) {
    const seen = new Set<string>();
    let input = value;
    for (;;) {
      const literal = scalar(input);
      if (literal !== undefined) return literal;
      const id = link(input);
      if (!id || seen.has(id)) return undefined;
      seen.add(id);
      const inputs = nodes.get(id)?.inputs;
      input = inputs?.[key] ?? inputs?.seed ?? inputs?.noise_seed ?? inputs?.value;
    }
  }

  const samplerIds = candidates.filter((id) => {
    const node = nodes.get(id);
    if (!node || !/sampler/i.test(node.type)) return false;
    return Boolean(
      node.inputs.latent_image || node.inputs.latent || node.inputs.positive || node.inputs.guider,
    );
  });
  const positive: string[] = [];
  const negative: string[] = [];
  const passes: SamplingPass[] = [];
  const collectConditioning = (inputs: RecordValue) => {
    positive.push(...collectText(inputs.positive ?? inputs.positive_prompt));
    negative.push(...collectText(inputs.negative ?? inputs.negative_prompt));
  };

  // Input references follow the executed graph, including modular samplers and guiders.
  for (const id of samplerIds.toReversed()) {
    const node = nodes.get(id)!;
    const settings = { ...node.inputs };
    const related = ["noise", "guider", "sampler", "sigmas", "config"].flatMap((key) => {
      const linked = link(node.inputs[key]);
      return linked ? [linked] : [];
    });
    for (const relatedId of upstream(related)) {
      const component = nodes.get(relatedId)!;
      if (!/guider|noise|sampler|schedul/i.test(component.type)) continue;
      for (const [key, value] of Object.entries(component.inputs)) {
        if (!resolveSetting(settings[key], key) && resolveSetting(value, key))
          settings[key] = value;
      }
      if (/guider/i.test(component.type)) {
        collectConditioning(component.inputs);
        positive.push(...collectText(component.inputs.conditioning));
      }
      if (!scalar(settings.scheduler) && component.type.endsWith("Scheduler")) {
        settings.scheduler = component.type.replace(/([a-z\d])([A-Z])/g, "$1 $2");
      }
    }
    collectConditioning(node.inputs);

    const stages = Object.keys(settings)
      .filter((key) => /^stage\d+_steps$/.test(key))
      .map((key) => key.split("_")[0]!);
    for (const stage of stages.length ? stages : [""]) {
      const fields: GenerationSetting[] = samplingFields.flatMap(([label, keys]) => {
        const value = keys
          .map((key) =>
            resolveSetting(
              stage ? (settings[`${stage}_${key}`] ?? settings[key]) : settings[key],
              key,
            ),
          )
          .find((value) => value !== undefined);
        return value === undefined ? [] : [{ label, value }];
      });
      if (fields.length) {
        const label = node.title ?? node.type.replace(/([a-z\d])([A-Z])/g, "$1 $2");
        passes.push({
          label: stage ? `${label} · Stage ${stage.slice(5)}` : label,
          settings: fields,
        });
      }
    }
  }
  if (!samplerIds.length) {
    for (const id of candidates) {
      const node = nodes.get(id)!;
      collectConditioning(node.inputs);
    }
  }

  const positiveText = unique(positive);
  const negativeText = unique(negative);
  const textInputs =
    positiveText.length || negativeText.length
      ? []
      : unique(
          candidates.flatMap((id) => {
            const node = nodes.get(id);
            return node && /text.?encode/i.test(node.type) ? collectText([id, 0]) : [];
          }),
        );
  const title =
    text(workflow?.name) ?? text(workflow?.title) ?? text(object(workflow?.extra)?.workflow_name);
  return {
    positive: positiveText,
    negative: negativeText,
    textInputs,
    models: modelList(nodes, candidates, [...positiveText, ...negativeText, ...textInputs]),
    passes,
    multipleOutputs: outputNodes.length > 1 && !output,
    workflow: Array.isArray(workflow?.nodes) ? { title, nodes: workflow.nodes.length } : null,
    apiGraph: nodes.size ? { nodes: nodes.size } : null,
  };
}

const csvFields = /^([\w][\w /+()-]*):\s*(.*)$/s;
const hashListFields = new Set(["lora hashes", "ti hashes"]);

type HashKind = "checkpoint" | "lora" | "vae" | "clip" | "embedding" | "other";
interface ModelHash {
  kind: HashKind;
  name?: string;
  hash: string;
}

const normalizedModelName = (name: string) =>
  name
    .replaceAll("\\", "/")
    .replace(/\.(?:safetensors|ckpt|pt|pth|bin|gguf)$/i, "")
    .toLowerCase();

function sameModelName(left: string, right: string) {
  const a = normalizedModelName(left);
  const b = normalizedModelName(right);
  return a === b || a.split("/").at(-1) === b.split("/").at(-1);
}

const civitaiKinds: Record<string, GenerationModel["kind"]> = {
  checkpoint: "Checkpoint",
  lora: "LoRA",
  locon: "LoRA",
  lycoris: "LoRA",
  textualinversion: "Embedding",
  embedding: "Embedding",
  controlnet: "ControlNet",
  upscaler: "Upscaler",
  vae: "VAE",
  textencoder: "Text encoder",
  text_encoder: "Text encoder",
};

interface CivitaiResource {
  kind: GenerationModel["kind"];
  name?: string;
  version?: string;
  strength?: string;
  modelId?: number;
  versionId?: number;
  url?: string;
}

const positiveInteger = (value: unknown) => {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isInteger(number) && number > 0 ? number : undefined;
};

function civitaiUrl(modelId?: number, versionId?: number) {
  if (modelId && versionId)
    return `https://civitai.com/models/${modelId}?modelVersionId=${versionId}`;
  if (versionId) return `https://civitai.com/model-versions/${versionId}`;
  if (modelId) return `https://civitai.com/models/${modelId}`;
  return undefined;
}

function readCivitaiResources(resources?: string, metadata?: string): CivitaiResource[] {
  const found = new Map<string, CivitaiResource>();
  const add = (resource: CivitaiResource) => {
    if (!resource.url) return;
    const id = `${resource.kind}:${resource.versionId ?? resource.modelId ?? resource.url}`;
    const existing = found.get(id);
    if (!existing) found.set(id, resource);
    else {
      existing.name ??= resource.name;
      existing.version ??= resource.version;
      existing.strength ??= resource.strength;
      existing.modelId ??= resource.modelId;
      existing.versionId ??= resource.versionId;
    }
  };

  const addUrn = (value: string, strength?: string) => {
    for (const match of value.matchAll(/([a-z][\w-]*):civitai:(\d+)(?:@(\d+))?/gi)) {
      const kind = civitaiKinds[match[1]!.toLowerCase()];
      if (!kind) continue;
      const modelId = positiveInteger(match[2]);
      const versionId = positiveInteger(match[3]);
      add({
        kind,
        ...(strength ? { strength } : {}),
        ...(modelId ? { modelId } : {}),
        ...(versionId ? { versionId } : {}),
        url: civitaiUrl(modelId, versionId),
      });
    }
  };

  const addJson = (raw?: string) => {
    if (!raw) return false;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return false;
    }
    const entries = Array.isArray(parsed) ? parsed : object(parsed)?.resources;
    if (!Array.isArray(entries)) return false;
    for (const entry of entries) {
      const item = object(entry);
      if (!item) continue;
      const strength = scalar(item.weight ?? item.strength);
      const air = text(item.air);
      if (air) addUrn(air, strength);
      const kind = civitaiKinds[text(item.type)?.toLowerCase() ?? ""];
      if (!kind) continue;
      const modelId = positiveInteger(item.modelId);
      const versionId = positiveInteger(item.modelVersionId);
      const name = text(item.modelName);
      const version = text(item.modelVersionName);
      add({
        kind,
        ...(name ? { name } : {}),
        ...(version ? { version } : {}),
        ...(strength ? { strength } : {}),
        ...(modelId ? { modelId } : {}),
        ...(versionId ? { versionId } : {}),
        url: civitaiUrl(modelId, versionId),
      });
    }
    return true;
  };

  const parsedResources = addJson(resources);
  if (!parsedResources && resources) addUrn(resources);
  addJson(metadata);
  return [...found.values()];
}

function readHashes(fields: Map<string, string>, objectHashes?: RecordValue): ModelHash[] {
  const found = new Map<string, ModelHash>();
  const add = (rawKey: string, value: unknown) => {
    const hash = text(value) ?? scalar(value);
    if (!hash) return;
    const key = rawKey.trim();
    const prefixed = /^(lora|embed|embedding|ti):\s*(.+)$/i.exec(key);
    const name = prefixed?.[2]?.trim();
    const lower = key.toLowerCase();
    const kind: HashKind = prefixed
      ? /^lora$/i.test(prefixed[1]!)
        ? "lora"
        : "embedding"
      : lower === "model" || lower === "checkpoint"
        ? "checkpoint"
        : lower === "vae"
          ? "vae"
          : lower === "clip"
            ? "clip"
            : "other";
    const entry: ModelHash = { kind, ...(name ? { name } : {}), hash };
    const id = `${kind}:${name?.toLowerCase() ?? ""}`;
    if (!found.has(id)) found.set(id, entry);
  };

  for (const [key, value] of Object.entries(objectHashes ?? {})) add(key, value);
  for (const [field, prefix] of [
    ["Lora hashes", "lora"],
    ["TI hashes", "embed"],
  ] as const) {
    for (const part of (fields.get(field) ?? "").split(",")) {
      const colon = part.lastIndexOf(":");
      if (colon < 1) continue;
      const name = part.slice(0, colon).trim();
      const hash = part.slice(colon + 1).trim();
      if (name) add(`${prefix}:${name}`, hash);
    }
  }
  return [...found.values()];
}

function findHash(hashes: ModelHash[], kind: HashKind, name?: string) {
  if (kind === "checkpoint") return hashes.find((entry) => entry.kind === kind);
  if (!name) return undefined;
  const exact = hashes.find(
    (entry) =>
      entry.kind === kind &&
      entry.name &&
      normalizedModelName(entry.name) === normalizedModelName(name),
  );
  if (exact) return exact;
  const base = normalizedModelName(name).split("/").at(-1);
  const matches = hashes.filter(
    (entry) =>
      entry.kind === kind &&
      entry.name &&
      normalizedModelName(entry.name).split("/").at(-1) === base,
  );
  return matches.length === 1 ? matches[0] : undefined;
}

const hashLabels: Record<HashKind, string> = {
  checkpoint: "Checkpoint hash",
  lora: "LoRA hash",
  vae: "VAE hash",
  clip: "Text encoder hash",
  embedding: "Embedding hash",
  other: "Hash",
};

function hashLabel(entry: ModelHash) {
  const label = hashLabels[entry.kind];
  return entry.name && entry.kind !== "checkpoint" ? `${label} · ${entry.name}` : label;
}

const readableKeys: Record<string, string> = {
  lora: "LoRA",
  embed: "Embedding",
  embedding: "Embedding",
  ti: "Embedding",
  model: "Checkpoint",
  checkpoint: "Checkpoint",
  vae: "VAE",
  clip: "Text encoder",
};

function readableKey(key: string) {
  const prefixed = /^(lora|embed|embedding|ti|model|checkpoint|vae|clip):\s*(.+)$/i.exec(key);
  if (prefixed)
    return `${readableKeys[prefixed[1]!.toLowerCase()] ?? prefixed[1]} · ${prefixed[2]!.trim()}`;
  return key;
}

function readableJson(value: unknown, depth = 0): string | undefined {
  const literal = scalar(value);
  if (literal !== undefined) return literal;
  if (depth >= 3) return undefined;
  if (Array.isArray(value)) {
    const parts = value
      .map((item) => readableJson(item, depth + 1))
      .filter((item): item is string => Boolean(item));
    return parts.length ? parts.join(", ") : undefined;
  }
  const record = object(value);
  if (!record) return undefined;
  const parts = Object.entries(record).flatMap(([key, item]) => {
    const readable = readableJson(item, depth + 1);
    return readable === undefined ? [] : [`${readableKey(key)}: ${readable}`];
  });
  return parts.length ? parts.join(" · ") : undefined;
}

function readableSetting(value: string) {
  if (!/^[[{]/.test(value.trim())) return value;
  try {
    return readableJson(JSON.parse(value)) ?? value;
  } catch {
    return value;
  }
}

// Split the WebUI parameter line without cutting commas inside quoted strings or JSON.
function splitParameterFields(line: string) {
  const fields: string[] = [];
  let start = 0;
  let quoted = false;
  let depth = 0;
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    if (quoted) {
      if (char === "\\") index++;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === "{" || char === "[") depth++;
    else if (char === "}" || char === "]") depth = Math.max(0, depth - 1);
    else if (char === "," && depth === 0) {
      fields.push(line.slice(start, index));
      start = index + 1;
    }
  }
  fields.push(line.slice(start));
  return fields;
}

function applyCivitaiResources(models: GenerationModel[], resources: CivitaiResource[]) {
  for (const resource of resources) {
    let target = models.find(
      (model) =>
        model.kind === resource.kind && resource.name && sameModelName(model.name, resource.name),
    );
    target ??= models.find((model) => model.kind === resource.kind && !model.url);
    if (!target && resource.kind === "Checkpoint") {
      const bases = models.filter(
        (model) => model.kind === "Diffusion model" || model.kind === "Model",
      );
      if (bases.length === 1 && !bases[0]!.url) target = bases[0];
    }
    if (!target) {
      if (!resource.name) continue;
      models.push({
        kind: resource.kind,
        name: resource.name,
        ...(resource.strength && resource.kind === "LoRA" ? { strength: resource.strength } : {}),
        ...(resource.version ? { version: resource.version } : {}),
        ...(resource.url ? { url: resource.url } : {}),
      });
      continue;
    }
    if (resource.url) target.url ??= resource.url;
    if (resource.version) target.version ??= resource.version;
    if (resource.kind === "LoRA" && resource.strength) target.strength ??= resource.strength;
  }
}

function webUiGeneration(raw?: string) {
  if (!raw) return null;
  const lines = raw.trim().split(/\r?\n/);
  const fields = new Map<string, string>();
  const last = lines.at(-1) ?? "";
  for (const field of splitParameterFields(last)) {
    const match = csvFields.exec(field.trim());
    if (match?.[1] && match[2]) fields.set(match[1], match[2].replace(/^"(.*)"$/s, "$1"));
  }
  if (!["Steps", "Sampler", "Seed", "CFG scale"].some((key) => fields.has(key))) return null;
  lines.pop();
  const body = lines.join("\n");
  const marker = /(?:^|\n)Negative prompt:\s*/i.exec(body);
  const positive = text(marker ? body.slice(0, marker.index) : body);
  const negative = text(marker ? body.slice(marker.index + marker[0].length) : undefined);
  const objectHashes = jsonObject(fields.get("Hashes"));
  const hashes = readHashes(fields, objectHashes);
  const usedHashes = new Set<ModelHash>();
  const models: GenerationModel[] = [];
  const checkpoint = fields.get("Model");
  const checkpointHash = findHash(hashes, "checkpoint");
  const fieldCheckpointHash = text(fields.get("Model hash")) ?? text(fields.get("Checkpoint hash"));
  if (checkpoint) {
    if (checkpointHash) usedHashes.add(checkpointHash);
    const hash = checkpointHash?.hash ?? fieldCheckpointHash;
    models.push({
      kind: "Checkpoint",
      name: checkpoint,
      ...(hash ? { hash } : {}),
    });
  }
  const loras = new Map<string, string | undefined>();
  for (const match of body.matchAll(/<lora:([^:>]+):([+-]?(?:\d+(?:\.\d+)?|\.\d+))>/gi)) {
    const name = match[1]?.trim();
    if (name) loras.set(name, match[2]);
  }
  // Some WebUI savers strip inline LoRA tags and preserve the asset names in their hashes.
  for (const entry of hashes) {
    if (entry.kind !== "lora" || !entry.name) continue;
    if (![...loras.keys()].some((name) => sameModelName(name, entry.name!))) {
      loras.set(entry.name, undefined);
    }
  }
  for (const [name, strength] of loras) {
    const loraHash = findHash(hashes, "lora", name);
    if (loraHash) usedHashes.add(loraHash);
    models.push({
      kind: "LoRA",
      name,
      strength,
      ...(loraHash ? { hash: loraHash.hash } : {}),
    });
  }
  applyCivitaiResources(
    models,
    readCivitaiResources(fields.get("Civitai resources"), fields.get("Civitai metadata")),
  );
  const hashSettings = hashes
    .filter((entry) => !usedHashes.has(entry))
    .map((entry) => ({ label: hashLabel(entry), value: entry.hash }));
  const labels: Record<string, string> = {
    Seed: "Seed",
    Steps: "Steps",
    Sampler: "Sampler",
    "Schedule type": "Scheduler",
    "CFG scale": "CFG",
    "Denoising strength": "Denoise",
    "Clip skip": "Clip skip",
  };
  const settings = Object.entries(labels).flatMap(([key, label]) => {
    const value = fields.get(key);
    return value ? [{ label, value }] : [];
  });
  const extraSettings = [
    ...hashSettings,
    ...[...fields].flatMap(([label, value]) =>
      Object.hasOwn(labels, label) ||
      label === "Model" ||
      hashListFields.has(label.toLowerCase()) ||
      (label.toLowerCase() === "hashes" && objectHashes)
        ? []
        : [{ label, value: readableSetting(value) }],
    ),
  ];
  return {
    positive: positive ? [positive] : [],
    negative: negative ? [negative] : [],
    models,
    passes: settings.length ? [{ label: "Sampling", settings }] : [],
    extraSettings,
  };
}

export function interpretGeneration(
  raw: EmbeddedGeneration,
  filename: string,
): GenerationDetails | null {
  const comfy = comfyGeneration(jsonObject(raw.prompt), jsonObject(raw.workflow), filename);
  const webUi = webUiGeneration(raw.parameters);
  if (!comfy.apiGraph && !comfy.workflow && !webUi && !raw.textPrompt) return null;
  return {
    ...comfy,
    source:
      comfy.apiGraph || comfy.workflow ? "ComfyUI" : webUi ? "Stable Diffusion" : "Embedded prompt",
    positive: comfy.positive.length
      ? comfy.positive
      : (webUi?.positive ?? (raw.textPrompt ? [raw.textPrompt] : [])),
    negative: comfy.negative.length ? comfy.negative : (webUi?.negative ?? []),
    models: comfy.models.length ? comfy.models : (webUi?.models ?? []),
    passes: comfy.passes.length ? comfy.passes : (webUi?.passes ?? []),
    extraSettings: webUi?.extraSettings ?? [],
  };
}
