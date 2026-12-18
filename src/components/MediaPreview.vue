<script setup lang="ts">
import {
  Pin,
  ScanSearch,
  Tags,
  Maximize,
  Minimize,
  ChevronLeft,
  ChevronRight,
  Download,
  PanelRight,
  ArrowLeft,
  X,
} from "@lucide/vue";
import { useSlideshow } from "../slideshow";
import { toRef, onUnmounted, onMounted, ref, watch } from "vue";
import { mediaUrl, type GalleryItem as MediaItem } from "../../shared/library";

import { preference } from "../preferences";
import { clamp } from "../viewport";
import PreviewFilmstrip from "./PreviewFilmstrip.vue";
import ImageViewport from "./ImageViewport.vue";
import { useWorkspace } from "../workspace";
import FavoriteButton from "./FavoriteButton.vue";
import FavoriteError from "./FavoriteError.vue";
import MediaDetailsPanel from "./MediaDetailsPanel.vue";

const props = defineProps<{
  item: MediaItem | null;
  pins: MediaItem[];
  advance: (signal: AbortSignal) => Promise<"next" | "end" | "error">;
  nearby: MediaItem[];
  position: number;
  total: number;
  previous: boolean;
  next: boolean;
}>();
const emit = defineEmits<{
  pin: [item: MediaItem];
  close: [];
  step: [delta: number];
  select: [item: MediaItem];
}>();
const {
  open,
  review: { remember, status },
} = useWorkspace();
const slides = useSlideshow(toRef(props, "item"), props.advance);
const { playing, seconds, ready, message, pause } = slides;
const dialog = ref<HTMLDialogElement | null>(null);
const video = ref<HTMLVideoElement | null>(null);
const failed = ref(false);
const showDetails = ref(true);

const panelWidth = preference<number>("panel", 416, (v) => v >= 288 && v <= 640);
const full = ref(false);
const container = ref<HTMLElement>();
const fullButton = ref<HTMLButtonElement>();
let restoreDetails = true;
function leaveFull() {
  full.value = false;
  showDetails.value = restoreDetails;
  fullButton.value?.focus();
}
function onFullscreen() {
  if (full.value && !document.fullscreenElement) leaveFull();
}
async function toggleFull() {
  if (full.value) {
    if (document.fullscreenElement === container.value) await document.exitFullscreen();
    else leaveFull();
  } else {
    restoreDetails = showDetails.value;
    full.value = true;
    showDetails.value = false;
    try {
      await container.value?.requestFullscreen?.();
    } catch {
      /* Expanded dialog remains available. */
    }
  }
}
onMounted(() => document.addEventListener("fullscreenchange", onFullscreen));
onUnmounted(() => document.removeEventListener("fullscreenchange", onFullscreen));
function resize(e: PointerEvent) {
  if ((e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId))
    panelWidth.value = clamp(
      Math.round(dialog.value!.getBoundingClientRect().right - e.clientX),
      288,
      640,
    );
}
function syncDialog() {
  status.value = "";
  if (!props.item && full.value) leaveFull();
  failed.value = false;
  if (props.item && !dialog.value?.open) dialog.value?.showModal();
}
function finishClose() {
  if (!props.item) dialog.value?.close();
}

onMounted(syncDialog);
watch(() => props.item, syncDialog, { flush: "post" });

watch(
  video,
  (player, _, onCleanup) => {
    if (!player) return;
    onCleanup(() => player.pause());
    void player.play().catch(async (error: unknown) => {
      if (
        video.value !== player ||
        !(error instanceof DOMException) ||
        error.name !== "NotAllowedError"
      )
        return;
      // Some browsers allow autoplay only when muted.
      player.muted = true;
      await player.play().catch(() => {});
    });
  },
  { flush: "post" },
);

function onKeys(event: KeyboardEvent) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === "Escape" && full.value) {
    event.preventDefault();
    void toggleFull();
    return;
  }
  if (
    event.isComposing ||
    event.target instanceof HTMLSelectElement ||
    event.target instanceof HTMLInputElement ||
    event.target instanceof HTMLTextAreaElement
  )
    return;
  if (event.target instanceof HTMLVideoElement || window.getSelection()?.toString()) return;
  const delta =
    event.key === "ArrowLeft" && props.previous
      ? -1
      : event.key === "ArrowRight" && props.next
        ? 1
        : 0;
  if (delta) {
    event.preventDefault();
    pause();
    emit("step", delta);
  }
}
</script>

<template>
  <dialog
    ref="dialog"
    class="preview-dialog"
    @cancel.prevent="full ? toggleFull() : emit('close')"
    aria-labelledby="preview-title"
    @keydown="onKeys"
  >
    <Transition name="viewer" @after-leave="finishClose">
      <div
        v-if="item"
        ref="container"
        class="preview"
        :style="{ '--panel-width': panelWidth + 'px' }"
      >
        <header @click="pause">
          <button
            type="button"
            class="btn btn-ghost btn-sm preview-back"
            aria-label="Back to gallery"
            title="Back to gallery (Esc)"
            @click="emit('close')"
          >
            <ArrowLeft :size="18" aria-hidden="true" /><span>Gallery</span>
          </button>
          <div class="preview-title">
            <h2 id="preview-title">{{ item.name }}</h2>
            <span>{{ item.folder || "Library" }} · {{ position }} of {{ total }}</span>
          </div>
          <button
            class="btn btn-ghost preview-detail-toggle"
            type="button"
            aria-label="Details"
            title="Details (I)"
            :aria-expanded="showDetails"
            :aria-controls="showDetails ? 'media-details-panel' : undefined"
            @click="showDetails = !showDetails"
          >
            <PanelRight :size="18" /> <span>Details</span>
          </button>
          <button
            ref="fullButton"
            class="btn btn-ghost btn-square"
            :aria-label="full ? 'Exit fullscreen' : 'Fullscreen'"
            @click="toggleFull"
          >
            <Minimize v-if="full" :size="17" /><Maximize v-else :size="17" />
          </button>
          <FavoriteButton :item="item" />
          <button
            v-if="item.kind === 'image'"
            class="btn btn-ghost btn-square"
            aria-label="Pin for comparison"
            :aria-pressed="pins.some((p) => p.path === item?.path)"
            :disabled="pins.length >= 4 && !pins.some((p) => p.path === item?.path)"
            title="Pin for comparison (C)"
            @click="emit('pin', item)"
          >
            <Pin :size="17" />
          </button>
          <a
            class="btn btn-ghost btn-square"
            :href="mediaUrl('original', item)"
            :download="item.name"
            aria-label="Download original"
            title="Download original"
          >
            <Download :size="19" />
          </a>
          <button
            autofocus
            class="btn btn-ghost btn-square"
            type="button"
            aria-label="Close preview"
            @click="emit('close')"
          >
            <X :size="22" />
          </button>
        </header>
        <div class="preview-organize">
          <button
            v-if="item.kind === 'image'"
            class="btn btn-ghost btn-xs"
            @click="
              pause();
              open('Find similar', [item]);
            "
          >
            <ScanSearch :size="14" aria-hidden="true" /> Find similar
          </button>
          <span role="status">{{ status }}</span>
          <button
            class="btn btn-ghost btn-xs"
            @click="
              pause();
              open('Organize', [item]);
            "
          >
            <Tags :size="14" aria-hidden="true" /> Organize
            {{ item.rating ? item.rating + " ★" : "" }}
          </button>
        </div>
        <FavoriteError />
        <div class="pin-status" v-if="pins.length && item.kind === 'image'" role="status">
          {{
            pins.length >= 2
              ? pins.length + " images pinned. Close preview to compare or remove pins."
              : "One image pinned. Pin another to compare."
          }}
        </div>
        <div class="preview-body" :class="{ 'with-details': showDetails }">
          <div class="preview-viewer">
            <div class="preview-stage" @pointerdown="pause" @wheel.passive="pause">
              <button
                class="btn btn-circle preview-previous"
                type="button"
                aria-label="Previous item"
                :disabled="!previous"
                @click="
                  pause();
                  emit('step', -1);
                "
              >
                <ChevronLeft :size="21" />
              </button>
              <div class="preview-frame">
                <p v-if="failed">
                  This file can’t be previewed in your browser. You can download the original.
                </p>
                <ImageViewport
                  @ready="
                    ready = true;
                    remember(item);
                  "
                  @failed="slides.failed"
                  @move="pause"
                  v-else-if="item.kind === 'image'"
                  :key="item.path"
                  :item="item"
                />
                <video
                  @loadeddata="remember(item)"
                  v-else
                  :key="item.path"
                  ref="video"
                  :src="mediaUrl('original', item)"
                  :poster="mediaUrl('thumbnail', item)"
                  controls
                  playsinline
                  preload="metadata"
                  @error="failed = true"
                />
              </div>
              <button
                class="btn btn-circle preview-next"
                type="button"
                aria-label="Next item"
                :disabled="!next"
                @click="
                  pause();
                  emit('step', 1);
                "
              >
                <ChevronRight :size="21" />
              </button>
            </div>
            <div v-if="item.kind === 'image' && total > 1" class="slide-controls">
              <button class="btn btn-xs btn-ghost" :disabled="!ready" @click="slides.toggle">
                {{ playing ? "Pause slideshow" : "Play slideshow" }}
              </button>
              <select v-model.number="seconds" aria-label="Seconds per slide">
                <option v-for="n in [1, 3, 5, 10, 30]" :key="n" :value="n">{{ n }} s</option>
              </select>
              <span role="status">{{ message }}</span>
            </div>
            <PreviewFilmstrip
              v-if="nearby.length > 1"
              :items="nearby"
              :current="item.path"
              @select="
                pause();
                emit('select', $event);
              "
            />
          </div>
          <div
            v-if="showDetails"
            role="separator"
            class="panel-divider"
            aria-orientation="vertical"
            aria-label="Details width"
            :aria-valuenow="panelWidth"
            aria-valuemin="288"
            aria-valuemax="640"
            tabindex="0"
            @pointerdown="($event.currentTarget as HTMLElement).setPointerCapture($event.pointerId)"
            @pointermove="resize"
            @keydown.left.stop.prevent="panelWidth = Math.min(640, panelWidth + 16)"
            @keydown.right.stop.prevent="panelWidth = Math.max(288, panelWidth - 16)"
          ></div>
          <MediaDetailsPanel
            @pointerdown="pause"
            @focusin="pause"
            v-if="showDetails"
            :key="item.path"
            :item="item"
          />
        </div>
      </div>
    </Transition>
  </dialog>
</template>
