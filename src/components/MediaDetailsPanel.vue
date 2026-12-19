<script setup lang="ts">
import {
  BookmarkPlus,
  Boxes,
  Send,
  ClipboardCopy,
  Check,
  ChevronDown,
  Copy,
  Download,
  FileJson,
  PanelRight,
} from "@lucide/vue";
import { computed, onMounted, onUnmounted, ref } from "vue";
import {
  computeModelKeyHint,
  mediaUrl,
  type GenerationModel,
  type MediaDetails,
  type GalleryItem as MediaItem,
} from "../../shared/library";
import { settingsText } from "../settings";
import { useWorkspace } from "../workspace";
import GenerationModelName from "./GenerationModelName.vue";
import PromptText from "./PromptText.vue";

const { open, openModelInBrowser, api } = useWorkspace();
const emitCloseAndInspect = (model: GenerationModel) => {
  document.querySelector<HTMLButtonElement>(".preview-close")?.click();
  openModelInBrowser(computeModelKeyHint(model));
};
const transferMessage = ref("");
const sending = ref(false);
async function handoff() {
  const destination = details.value?.comfy;
  if (
    !destination ||
    sending.value ||
    !confirm(
      `Send the editable workflow JSON for ${props.item.name} to ${destination}? It may include prompts, local paths and node settings. No media or API graph will be sent. No generation will run.`,
    )
  )
    return;
  sending.value = true;
  try {
    const { name } = await api<{ name: string }>("transfer", {
      destination,
      item: { path: props.item.path, revision: props.item.revision },
    });
    transferMessage.value = "Saved in ComfyUI as " + name;
  } catch (e) {
    transferMessage.value = (e as Error).message;
  } finally {
    sending.value = false;
  }
}
const props = defineProps<{ item: MediaItem }>();
const details = ref<MediaDetails | null>(null);
const loading = ref(true);
const error = ref("");
const showRaw = ref(false);
const copied = ref(false);
const task = new AbortController();
let copyTimer: ReturnType<typeof setTimeout> | undefined;
const rawJson = computed(() => (details.value ? JSON.stringify(details.value, null, 2) : ""));
const generation = computed(() => details.value?.generation);
const baseKinds = new Set(["Checkpoint", "Diffusion model", "Model"]);
const extraKinds = new Set(["Embedding", "ControlNet", "Upscaler"]);
const assetKinds = new Set(["Text encoder", "VAE", "Detector"]);
const baseModels = computed(
  () => generation.value?.models.filter((model) => baseKinds.has(model.kind)) ?? [],
);
const loraModels = computed(
  () => generation.value?.models.filter((model) => model.kind === "LoRA") ?? [],
);
const extraModels = computed(
  () => generation.value?.models.filter((model) => extraKinds.has(model.kind)) ?? [],
);
const assetModels = computed(
  () => generation.value?.models.filter((model) => assetKinds.has(model.kind)) ?? [],
);
const listedModels = computed(() => [
  ...baseModels.value,
  ...loraModels.value,
  ...extraModels.value,
]);
const samplingLabel = computed(() => {
  const passes = generation.value?.passes;
  if (!passes?.length) return "";
  if (passes.length > 1) return `${passes.length} passes`;
  const settings = passes[0]?.settings;
  const steps = settings?.find((setting) => setting.label === "Steps")?.value;
  const sampler = settings?.find((setting) => setting.label === "Sampler")?.value;
  return [steps && `${steps} steps`, sampler].filter(Boolean).join(" · ");
});
const size = computed(() => {
  const units = ["B", "KiB", "MiB", "GiB"];
  const index =
    props.item.bytes > 0 ? Math.min(Math.floor(Math.log(props.item.bytes) / Math.log(1024)), 3) : 0;
  const value = props.item.bytes / 1024 ** index;
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: index ? 1 : 0 }).format(value)} ${units[index]}`;
});
const modified = computed(() =>
  new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(props.item.modified),
);

const decimal = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const duration = computed(() => {
  const seconds = details.value?.duration;
  if (!seconds) return "";
  if (seconds < 60) return `${decimal.format(seconds)} s`;
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor(total / 60) % 60;
  const remaining = String(total % 60).padStart(2, "0");
  return hours
    ? `${hours}:${String(minutes).padStart(2, "0")}:${remaining}`
    : `${minutes}:${remaining}`;
});
const codecNames: Record<string, string> = {
  h264: "H.264",
  hevc: "HEVC",
  av1: "AV1",
  vp8: "VP8",
  vp9: "VP9",
};
const codecLabel = (name: string) => codecNames[name] ?? name.toUpperCase();

async function resolveCivitaiLinks() {
  const models = details.value?.generation?.models;
  if (!models?.length) return;
  const hashes = [...new Set(models.flatMap((model) => (model.hash ? [model.hash] : [])))];
  if (!hashes.length) return;
  const query = new URLSearchParams();
  for (const hash of hashes.slice(0, 24)) query.append("hash", hash);
  try {
    const response = await fetch(`/api/civitai?${query}`, { signal: task.signal });
    if (!response.ok) return;
    const links = (await response.json()) as Record<
      string,
      { url?: string; name?: string; hash?: string } | null
    >;
    for (const model of models) {
      if (!model.hash) continue;
      const link = links[model.hash];
      if (link?.url) model.url ??= link.url;
      if (link?.name) model.linkName = link.name;
      if (link?.hash) model.hash ??= link.hash;
    }
  } catch {
    // Civitai lookup is optional; keep the plain model rows when it is unavailable.
  }
}

async function readDetails() {
  loading.value = true;
  error.value = "";
  try {
    const response = await fetch(mediaUrl("details", props.item), { signal: task.signal });
    if (!response.ok) {
      const result = await response.json().catch(() => null);
      throw new Error(result?.message ?? "The file metadata could not be read.");
    }
    details.value = (await response.json()) as MediaDetails;
    void resolveCivitaiLinks();
  } catch (cause) {
    if (!task.signal.aborted)
      error.value = cause instanceof Error ? cause.message : "File metadata unavailable.";
  } finally {
    if (!task.signal.aborted) loading.value = false;
  }
}

const fallback = ref("");
const settingsCopied = ref(false);
async function copySettings() {
  const g = generation.value;
  if (!g) return;
  const text = settingsText(g);
  try {
    await navigator.clipboard.writeText(text);
    settingsCopied.value = true;
    fallback.value = "";
  } catch {
    fallback.value = text;
  }
}
async function copyRaw() {
  try {
    await navigator.clipboard.writeText(rawJson.value);
    copied.value = true;
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => (copied.value = false), 1500);
  } catch {
    copied.value = false;
  }
}

onMounted(readDetails);
onUnmounted(() => {
  task.abort();
  clearTimeout(copyTimer);
});
</script>

<template>
  <aside id="media-details-panel" class="image-details" aria-label="Media details">
    <div v-if="showRaw && details" class="detail-raw-view">
      <div class="detail-section-heading">
        <h3>Raw data</h3>
        <div class="detail-heading-actions">
          <button class="btn btn-ghost btn-xs prompt-copy" type="button" @click="copyRaw">
            <Check v-if="copied" :size="14" aria-hidden="true" />
            <Copy v-else :size="14" aria-hidden="true" />
            {{ copied ? "Copied" : "Copy" }}
          </button>
          <button
            class="btn btn-ghost btn-xs detail-raw-toggle"
            type="button"
            @click="showRaw = false"
          >
            <PanelRight :size="14" aria-hidden="true" /> Details
          </button>
        </div>
      </div>
      <pre class="detail-raw-json">{{ rawJson }}</pre>
    </div>
    <template v-else>
      <div class="detail-generation">
        <div class="detail-section-heading">
          <h3>Generation</h3>
          <div class="detail-heading-actions">
            <span v-if="generation" class="detail-source">{{ generation.source }}</span>
            <button
              v-if="details"
              class="btn btn-ghost btn-xs detail-raw-toggle"
              type="button"
              @click="showRaw = true"
            >
              <FileJson :size="14" aria-hidden="true" /> Raw data
            </button>
          </div>
        </div>
        <p v-if="loading" class="detail-message" role="status">
          <span class="loading loading-spinner loading-xs" aria-hidden="true"></span> Reading
          metadata…
        </p>
        <div v-else-if="error" class="detail-message">
          <p>{{ error }}</p>
          <button class="details-link" type="button" @click="readDetails">Try again</button>
        </div>
        <p v-else-if="!generation" class="detail-message">
          This {{ item.kind }} has no recognized generation metadata.
        </p>
        <template v-else>
          <PromptText
            v-if="generation.positive.length"
            :prompts="generation.positive"
            label="Prompt"
          />
          <PromptText
            v-else-if="generation.textInputs.length"
            :prompts="generation.textInputs"
            label="Text inputs"
          />
          <p v-if="generation.multipleOutputs" class="detail-subtle">
            This workflow has multiple outputs. The generation details may include other branches.
          </p>

          <section v-if="listedModels.length" class="detail-models" aria-label="Models">
            <h4>{{ listedModels.length === 1 ? "Model" : "Models" }}</h4>
            <ul>
              <li v-for="model in baseModels" :key="`base:${model.kind}:${model.name}`">
                <GenerationModelName :model="model" />
                <span class="model-meta">
                  <span
                    v-if="model.kind !== 'Checkpoint' || baseModels.length > 1"
                    class="model-kind"
                    >{{ model.kind }}</span
                  >
                  <span v-if="model.baseModel" class="model-kind">{{ model.baseModel }}</span>
                  <span v-if="model.version" class="model-kind">{{ model.version }}</span>
                  <span v-if="model.hash" class="model-hash" :title="model.hash">{{
                    model.hash
                  }}</span>
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs btn-square model-inspect-btn"
                    :aria-label="`Inspect ${model.linkName || model.name} in Models`"
                    :title="`Inspect ${model.linkName || model.name} in Models`"
                    @click="emitCloseAndInspect(model)"
                  >
                    <Boxes :size="13" aria-hidden="true" />
                  </button>
                </span>
              </li>
              <li v-for="model in loraModels" :key="`lora:${model.name}`">
                <GenerationModelName :model="model" />
                <span class="model-meta">
                  <span class="model-kind"
                    >LoRA<template v-if="model.strength"> · {{ model.strength }}</template
                    ><template v-if="model.version"> · {{ model.version }}</template></span
                  >
                  <span v-if="model.hash" class="model-hash" :title="model.hash">{{
                    model.hash
                  }}</span>
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs btn-square model-inspect-btn"
                    :aria-label="`Inspect ${model.linkName || model.name} in Models`"
                    :title="`Inspect ${model.linkName || model.name} in Models`"
                    @click="emitCloseAndInspect(model)"
                  >
                    <Boxes :size="13" aria-hidden="true" />
                  </button>
                </span>
              </li>
              <li v-for="model in extraModels" :key="`extra:${model.kind}:${model.name}`">
                <GenerationModelName :model="model" />
                <span class="model-meta">
                  <span class="model-kind"
                    >{{ model.kind
                    }}<template v-if="model.version"> · {{ model.version }}</template></span
                  >
                  <span v-if="model.hash" class="model-hash" :title="model.hash">{{
                    model.hash
                  }}</span>
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs btn-square model-inspect-btn"
                    :aria-label="`Inspect ${model.linkName || model.name} in Models`"
                    :title="`Inspect ${model.linkName || model.name} in Models`"
                    @click="emitCloseAndInspect(model)"
                  >
                    <Boxes :size="13" aria-hidden="true" />
                  </button>
                </span>
              </li>
            </ul>
          </section>

          <div v-if="generation.workflow || generation.apiGraph" class="workflow-card">
            <span class="workflow-icon"><FileJson :size="20" aria-hidden="true" /></span>
            <div class="workflow-description">
              <h4>
                {{
                  generation.workflow?.title ||
                  (generation.workflow ? "ComfyUI workflow" : "ComfyUI API graph")
                }}
              </h4>
              <p v-if="generation.workflow">
                {{ generation.workflow.nodes }} nodes · Editable in ComfyUI
              </p>
              <p v-else>{{ generation.apiGraph?.nodes }} nodes · API format</p>
            </div>
            <div class="workflow-actions">
              <a
                class="btn btn-ghost btn-square btn-sm"
                :href="mediaUrl(generation.workflow ? 'workflow' : 'api-graph', item)"
                :aria-label="generation.workflow ? 'Download workflow' : 'Download API graph'"
                :title="generation.workflow ? 'Download workflow' : 'Download API graph'"
                download
                ><Download :size="17"
              /></a>
              <a
                v-if="generation.workflow && generation.apiGraph"
                class="btn btn-ghost btn-square btn-sm"
                :href="mediaUrl('api-graph', item)"
                aria-label="Download API graph"
                title="Download API graph"
                download
                ><FileJson :size="17"
              /></a>
            </div>
          </div>

          <div class="detail-actions">
            <button class="btn btn-ghost btn-xs" type="button" @click="open('Prompts', [item])">
              <BookmarkPlus :size="14" aria-hidden="true" /> Save prompt
            </button>
            <button class="btn btn-ghost btn-xs" type="button" @click="copySettings">
              <Check v-if="settingsCopied" :size="14" aria-hidden="true" />
              <ClipboardCopy v-else :size="14" aria-hidden="true" />
              {{ settingsCopied ? "Settings copied" : "Copy generation settings" }}
            </button>
            <button
              v-if="details?.comfy && generation.workflow"
              class="btn btn-ghost btn-xs"
              type="button"
              @click="handoff"
              :disabled="sending"
            >
              <Send :size="14" aria-hidden="true" />
              {{ sending ? "Sending workflow…" : "Send to ComfyUI" }}
            </button>
          </div>
          <template v-if="details?.comfy && generation.workflow">
            <p class="detail-message">Editable JSON to {{ details.comfy }}. Saves a file only.</p>
            <p class="detail-message" role="status">{{ transferMessage }}</p>
          </template>
          <label v-if="fallback"
            >Clipboard unavailable. Select and copy below.<textarea
              readonly
              :value="fallback"
              @focus="($event.target as HTMLTextAreaElement).select()"
            ></textarea>
          </label>
          <div class="detail-disclosures">
            <details v-if="generation.negative.length">
              <summary>Negative prompt <ChevronDown :size="16" aria-hidden="true" /></summary>
              <PromptText :prompts="generation.negative" />
            </details>

            <details v-if="generation.passes.length">
              <summary>
                Sampler settings
                <span v-if="samplingLabel" class="detail-summary-text">{{ samplingLabel }}</span>
                <ChevronDown :size="16" aria-hidden="true" />
              </summary>
              <div class="detail-expanded">
                <section v-for="(pass, index) in generation.passes" :key="index">
                  <h4 v-if="pass.label !== 'Sampling'">{{ pass.label }}</h4>
                  <dl class="detail-list">
                    <div v-for="setting in pass.settings" :key="setting.label">
                      <dt>{{ setting.label }}</dt>
                      <dd>{{ setting.value }}</dd>
                    </div>
                  </dl>
                </section>
              </div>
            </details>

            <details v-if="assetModels.length">
              <summary>
                Text encoders and VAE
                <span class="detail-summary-text">{{ assetModels.length }}</span>
                <ChevronDown :size="16" aria-hidden="true" />
              </summary>
              <ul class="detail-expanded asset-list">
                <li v-for="model in assetModels" :key="`${model.kind}:${model.name}`">
                  <GenerationModelName :model="model" />
                  <span class="model-meta">
                    <span class="model-kind"
                      >{{ model.kind
                      }}<template v-if="model.version"> · {{ model.version }}</template></span
                    >
                    <span v-if="model.hash" class="model-hash" :title="model.hash">{{
                      model.hash
                    }}</span>
                  </span>
                </li>
              </ul>
            </details>
          </div>
        </template>
      </div>

      <section class="detail-file">
        <div class="detail-section-heading"><h3>File information</h3></div>
        <dl class="detail-list">
          <div v-if="details">
            <dt>Dimensions</dt>
            <dd>{{ details.width }} × {{ details.height }} px</dd>
          </div>
          <div v-if="details">
            <dt>Format</dt>
            <dd>{{ details.format.toUpperCase() }}</dd>
          </div>
          <div v-if="duration">
            <dt>Duration</dt>
            <dd>{{ duration }}</dd>
          </div>
          <div v-if="details?.frameRate">
            <dt>Frame rate</dt>
            <dd>{{ decimal.format(details.frameRate) }} fps</dd>
          </div>
          <div v-if="details?.videoCodec">
            <dt>Video codec</dt>
            <dd>{{ codecLabel(details.videoCodec) }}</dd>
          </div>
          <div v-if="details?.audioCodec">
            <dt>Audio codec</dt>
            <dd>{{ codecLabel(details.audioCodec) }}</dd>
          </div>
          <div>
            <dt>Size</dt>
            <dd>{{ size }}</dd>
          </div>
          <div>
            <dt>Modified</dt>
            <dd>{{ modified }}</dd>
          </div>
          <div>
            <dt>Folder</dt>
            <dd>{{ item.folder || "Library" }}</dd>
          </div>
        </dl>
      </section>
    </template>
  </aside>
</template>
