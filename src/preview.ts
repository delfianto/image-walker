import { computed, ref, watch } from "vue";
import type { GalleryItem } from "../shared/library";
import type { Library } from "./library";

export function usePreview(
  library: Pick<
    Library,
    "media" | "next" | "loadMore" | "loadMoreError" | "loadFolder" | "loading"
  > &
    Partial<Pick<Library, "show">>,
) {
  const { media, next, loadMore, loadMoreError, loadFolder, loading } = library;
  const previewIndex = ref(-1);
  let refreshAfterPreview = false;
  const sourceItem = ref<GalleryItem | null>(null);
  const preview = computed(() => sourceItem.value ?? media.value[previewIndex.value] ?? null);
  // Keep thumbnail work bounded even after many Feed pages have loaded.
  const radius = 12;
  const count = radius * 2 + 1;
  const stripStart = computed(() =>
    Math.max(0, Math.min(previewIndex.value - radius, media.value.length - count)),
  );
  const nearby = computed(() => {
    if (previewIndex.value < 0) return [];
    const start = stripStart.value;
    return media.value.slice(start, start + count).filter((item): item is GalleryItem => !!item);
  });

  watch([previewIndex, () => media.value.length], ([index]) => {
    const start = stripStart.value;
    const end = Math.min(media.value.length, start + count);
    void library.show?.(
      index < 0 ? [] : Array.from({ length: end - start }, (_, i) => start + i),
      true,
    );
  });
  watch(previewIndex, (index) => {
    if (index >= 0 && index + radius >= media.value.length && next.value && !loadMoreError.value)
      void loadMore();
  });

  function openSource(item: GalleryItem) {
    previewIndex.value = -1;
    sourceItem.value =
      media.value.find((entry) => entry?.path === item.path && entry.revision === item.revision) ??
      item;
  }
  function close() {
    sourceItem.value = null;
    previewIndex.value = -1;
  }
  function refresh() {
    if (preview.value) refreshAfterPreview = true;
    else void loadFolder();
  }
  watch(
    loading,
    (active) => {
      if (active) {
        refreshAfterPreview = false;
        close();
      }
    },
    { flush: "sync" },
  );
  watch(preview, (item) => {
    if (!item && refreshAfterPreview) void loadFolder();
  });

  async function advanceSlide(signal: AbortSignal): Promise<"next" | "end" | "error"> {
    if (sourceItem.value) return "end";
    const current = preview.value;
    let index = previewIndex.value + 1;
    while (current && preview.value === current && !signal.aborted) {
      while (index < media.value.length) {
        if (!media.value[index]) {
          if (!(await library.show?.([previewIndex.value, index], true))) return "error";
          if (signal.aborted || preview.value !== current) return "end";
        }
        if (media.value[index]?.kind === "image") {
          previewIndex.value = index;
          return "next";
        }
        index++;
      }
      if (!next.value) return "end";
      await loadMore();
      if (loadMoreError.value) return "error";
    }
    return "end";
  }
  async function stepPreview(delta: number) {
    if (sourceItem.value) return;
    const current = preview.value;
    const target = previewIndex.value + delta;
    if (target >= media.value.length && next.value) await loadMore();
    if (
      current &&
      preview.value === current &&
      target >= 0 &&
      target < media.value.length &&
      !media.value[target]
    ) {
      if (!(await library.show?.([previewIndex.value, target], true))) return;
    }
    if (preview.value === current && current && target >= 0 && media.value[target]) {
      previewIndex.value = target;
    }
  }

  function openPreview(item: GalleryItem) {
    sourceItem.value = null;
    previewIndex.value = media.value.indexOf(item);
  }

  return {
    preview,
    previewIndex,
    sourceItem,
    nearby,
    openSource,
    openPreview,
    close,
    refresh,
    advanceSlide,
    stepPreview,
  };
}
