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
  ["clip_name", "Text encoder"],
  ["clip_name1", "Text encoder"],
  ["clip_name2", "Text encoder"],
  ["clip_name3", "Text encoder"],
  ["vae_name", "VAE"],
]);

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

function modelList(nodes: Map<string, Node>, ids: string[]) {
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
      const kind = roles.get(key);
      if (kind && name && !/^(none|disabled)$/i.test(name)) {
        add(kind, name, kind === "LoRA" ? scalar(node.inputs.strength_model) : undefined);
      }
      if (!/^lora_\d+$/.test(key)) continue;
      const lora = object(value);
      const loraName = text(lora?.lora);
      if (loraName && lora?.on !== false) add("LoRA", loraName, scalar(lora?.strength));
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
  const title =
    text(workflow?.name) ?? text(workflow?.title) ?? text(object(workflow?.extra)?.workflow_name);
  return {
    positive: positiveText,
    negative: negativeText,
    textInputs:
      positiveText.length || negativeText.length
        ? []
        : unique(
            candidates.flatMap((id) => {
              const node = nodes.get(id);
              return node && /text.?encode/i.test(node.type) ? collectText([id, 0]) : [];
            }),
          ),
    models: modelList(nodes, candidates),
    passes,
    multipleOutputs: outputNodes.length > 1 && !output,
    workflow: Array.isArray(workflow?.nodes) ? { title, nodes: workflow.nodes.length } : null,
    apiGraph: nodes.size ? { nodes: nodes.size } : null,
  };
}

const csvFields = /^([\w][\w /+()-]*):\s*(.*)$/s;

function webUiGeneration(raw?: string) {
  if (!raw) return null;
  const lines = raw.trim().split(/\r?\n/);
  const fields = new Map<string, string>();
  const last = lines.at(-1) ?? "";
  for (const field of last.match(/(?:[^,"{}]|"(?:\\.|[^"\\])*"|\{[^}]*\})+/g) ?? []) {
    const match = csvFields.exec(field.trim());
    if (match?.[1] && match[2]) fields.set(match[1], match[2].replace(/^"(.*)"$/s, "$1"));
  }
  if (!["Steps", "Sampler", "Seed", "CFG scale"].some((key) => fields.has(key))) return null;
  lines.pop();
  const body = lines.join("\n");
  const marker = /(?:^|\n)Negative prompt:\s*/i.exec(body);
  const positive = text(marker ? body.slice(0, marker.index) : body);
  const negative = text(marker ? body.slice(marker.index + marker[0].length) : undefined);
  const models: GenerationModel[] = [];
  const checkpoint = fields.get("Model");
  if (checkpoint) models.push({ kind: "Checkpoint", name: checkpoint });
  const loras = new Map<string, string | undefined>();
  for (const match of body.matchAll(/<lora:([^:>]+):([+-]?(?:\d+(?:\.\d+)?|\.\d+))>/gi)) {
    const name = match[1]?.trim();
    if (name) loras.set(name, match[2]);
  }
  // Some WebUI savers strip inline LoRA tags and preserve the asset names in their hashes.
  const hashNames = [
    ...Array.from(
      (fields.get("Lora hashes") ?? "").matchAll(/(?:^|,)\s*([^:]+):\s*[a-f\d]+(?=\s*(?:,|$))/gi),
      (match) => match[1]?.trim(),
    ),
    ...Object.keys(jsonObject(fields.get("Hashes")) ?? {})
      .filter((key) => key.startsWith("lora:"))
      .map((key) => key.slice(5).trim()),
  ];
  for (const name of hashNames) if (name && !loras.has(name)) loras.set(name, undefined);
  for (const [name, strength] of loras) models.push({ kind: "LoRA", name, strength });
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
  const extraSettings = [...fields].flatMap(([label, value]) =>
    Object.hasOwn(labels, label) || label === "Model" ? [] : [{ label, value }],
  );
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
