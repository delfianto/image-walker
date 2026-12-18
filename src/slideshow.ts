import { onUnmounted, ref, watch, type Ref } from "vue";
import type { GalleryItem } from "../shared/library";
import { preference } from "./preferences";

export function useSlideshow(
  item: Ref<GalleryItem | null>,
  advance: (signal: AbortSignal) => Promise<"next" | "end" | "error">,
) {
  const playing = ref(false);
  const seconds = preference<number>("slideSeconds", 5, (n) => [1, 3, 5, 10, 30].includes(n));
  const ready = ref(false);
  const message = ref("");
  function pause() {
    playing.value = false;
  }
  function toggle() {
    message.value = "";
    playing.value = !playing.value;
  }
  function failed() {
    if (playing.value) message.value = "Slideshow paused. Retry this image or choose another.";
    pause();
  }
  watch(item, (current) => {
    ready.value = false;
    message.value = "";
    if (current?.kind !== "image") pause();
  });
  watch([playing, seconds, ready, item], (_, __, cleanup) => {
    if (!playing.value || !ready.value || !item.value) return;
    const task = new AbortController();
    const timer = window.setTimeout(async () => {
      const result = await advance(task.signal);
      if (task.signal.aborted || result === "next") return;
      pause();
      message.value =
        result === "end" ? "End of slideshow" : "More images could not be loaded. Play to retry.";
    }, seconds.value * 1000);
    cleanup(() => {
      window.clearTimeout(timer);
      task.abort();
    });
  });
  function visibility() {
    if (document.hidden) pause();
  }
  document.addEventListener("visibilitychange", visibility);
  onUnmounted(() => document.removeEventListener("visibilitychange", visibility));
  return { playing, seconds, ready, message, pause, toggle, failed };
}
