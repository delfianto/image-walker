import { ref, watch } from "vue";
import type { GalleryItem } from "../shared/library";
import type { Library } from "./library";
import { checkItems } from "./selection";

export function usePins(library: Library) {
  const pins = ref<GalleryItem[]>([]);
  const labels = ref(new Map<string, string>());
  watch(
    () => pins.value.map((item) => item.path),
    (paths) => {
      for (const path of labels.value.keys()) if (!paths.includes(path)) labels.value.delete(path);
      const used = new Set(labels.value.values());
      const free = ["A", "B", "C", "D"].filter((label) => !used.has(label));
      for (const path of paths) if (!labels.value.has(path)) labels.value.set(path, free.shift()!);
    },
    { flush: "pre" },
  );
  const comparing = ref(false);
  const pinError = ref("");
  function removePin(item: GalleryItem) {
    comparing.value = false;
    pins.value = pins.value.filter((entry) => entry.path !== item.path);
  }
  function pin(item: GalleryItem) {
    if (pins.value.some((entry) => entry.path === item.path)) removePin(item);
    else if (pins.value.length < 4) pins.value.push(item);
  }
  async function openComparison(items = [...pins.value]) {
    const signal = library.signal;
    if (!signal) return;
    pinError.value = "";
    try {
      const stale = await checkItems(items, library.libraryId.value, signal);
      if (signal.aborted || items.length < 2) return;
      if (stale.size) {
        pins.value = items.filter((item) => !stale.has(item.path));
        pinError.value = "A pinned file changed. Refresh and pin it again.";
        return;
      }
      pins.value = items;
      comparing.value = true;
    } catch (e) {
      if (!signal.aborted) pinError.value = (e as Error).message;
    }
  }

  async function reconcile(id: string, signal: AbortSignal) {
    const stale = await checkItems(pins.value, id, signal);
    if (!signal.aborted && stale.size) {
      pins.value = pins.value.filter((item) => !stale.has(item.path));
      pinError.value = "A changed or missing image was unpinned.";
    }
  }
  function reset() {
    pins.value = [];
    comparing.value = false;
    pinError.value = "";
  }
  return { pins, labels, comparing, pinError, removePin, pin, openComparison, reconcile, reset };
}
