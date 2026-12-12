<script setup lang="ts">
import { ChevronDown, Download, FileJson } from "@lucide/vue";
import { computed, onMounted, onUnmounted, ref } from "vue";
import { mediaUrl, type MediaDetails, type MediaItem } from "../../shared/library";
import PromptText from "./PromptText.vue";

const props = defineProps<{ item: MediaItem }>();
const details = ref<MediaDetails | null>(null);
const loading = ref(true);
const error = ref("");
const task = new AbortController();
const generation = computed(() => details.value?.generation);
const modelKinds = new Set(["Checkpoint", "Diffusion model", "Model"]);
const primaryModels = computed(
  () => generation.value?.models.filter((model) => modelKinds.has(model.kind)) ?? [],
);
const supportingModels = computed(
  () => generation.value?.models.filter((model) => !modelKinds.has(model.kind)) ?? [],
);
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
  } catch (cause) {
    if (!task.signal.aborted)
      error.value = cause instanceof Error ? cause.message : "File metadata unavailable.";
  } finally {
    if (!task.signal.aborted) loading.value = false;
  }
}

onMounted(readDetails);
onUnmounted(() => task.abort());
</script>

<template>
  <aside id="media-details-panel" class="image-details" aria-label="Media details">
    <div class="detail-generation">
      <div class="detail-section-heading">
        <h3>Generation</h3>
        <span v-if="generation" class="detail-source">{{ generation.source }}</span>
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

        <section v-if="primaryModels.length" class="detail-models" aria-label="Models">
          <h4>{{ primaryModels.length === 1 ? "Model" : "Models" }}</h4>
          <ul>
            <li v-for="model in primaryModels" :key="`${model.kind}:${model.name}`">
              <span class="model-name">{{ model.name }}</span>
              <span class="model-kind">{{ model.kind }}</span>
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
          <a
            class="btn btn-ghost btn-square btn-sm"
            :href="mediaUrl(generation.workflow ? 'workflow' : 'api-graph', item)"
            :aria-label="generation.workflow ? 'Download workflow' : 'Download API graph'"
            :title="generation.workflow ? 'Download workflow' : 'Download API graph'"
            download
            ><Download :size="17"
          /></a>
        </div>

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

          <details v-if="supportingModels.length">
            <summary>
              LoRAs and supporting models
              <span class="detail-summary-text">{{ supportingModels.length }}</span>
              <ChevronDown :size="16" aria-hidden="true" />
            </summary>
            <ul class="detail-expanded asset-list">
              <li
                v-for="model in supportingModels"
                :key="`${model.kind}:${model.name}:${model.strength}`"
              >
                <span class="model-name">{{ model.name }}</span>
                <span class="model-kind"
                  >{{ model.kind
                  }}<template v-if="model.strength"> · {{ model.strength }}</template></span
                >
              </li>
            </ul>
          </details>

          <details
            v-if="generation.extraSettings.length || (generation.workflow && generation.apiGraph)"
          >
            <summary>
              More generation metadata <ChevronDown :size="16" aria-hidden="true" />
            </summary>
            <div class="detail-expanded">
              <dl v-if="generation.extraSettings.length" class="detail-list">
                <div v-for="setting in generation.extraSettings" :key="setting.label">
                  <dt>{{ setting.label }}</dt>
                  <dd>{{ setting.value }}</dd>
                </div>
              </dl>
              <a
                v-if="generation.workflow && generation.apiGraph"
                class="details-link detail-download"
                :href="mediaUrl('api-graph', item)"
                download
              >
                <Download :size="15" /> Download API graph
              </a>
            </div>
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
  </aside>
</template>
