import { computed, inject, provide, ref, watch, type Ref, type InjectionKey } from "vue";
import type { GalleryItem, LibraryView } from "../shared/library";
import { preference } from "./preferences";

const displayKey: InjectionKey<ReturnType<typeof useDisplay>> = Symbol("display");
export function displaySettings() {
  return inject(displayKey)!;
}

export function useDisplay(view: Ref<LibraryView>, items: Ref<GalleryItem[]>) {
  const collapsed = preference<boolean>("collapsed", false);
  const masonry = preference<boolean>("masonry", false);
  const model = preference<boolean>("model", false);
  const dimensions = preference<boolean>("dimensions", false);
  const hearts = preference<boolean>("hearts", true);
  const density = (key: string) =>
    preference<number>("density." + key, 100, (n) => n >= 75 && n <= 200);
  const sizes: Record<LibraryView, Ref<number>> = {
    folders: density("folders"),
    wall: density("wall"),
    walk: density("walk"),
    collections: density("collections"),
    history: density("history"),
    models: density("models"),
    prompts: density("prompts"),
    duplicates: density("duplicates"),
    analytics: density("analytics"),
  };
  const size = computed({
    get: () => sizes[view.value].value,
    set: (v) => {
      sizes[view.value].value = v;
    },
  });
  function reset() {
    collapsed.value = masonry.value = model.value = dimensions.value = false;
    hearts.value = true;
    size.value = 100;
  }
  const wall = ref<HTMLElement>();
  const width = ref(0),
    base = ref(152);
  watch(wall, (element, _, cleanup) => {
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      width.value = entry.contentRect.width;
      base.value =
        parseFloat(getComputedStyle(document.documentElement).fontSize) *
        (matchMedia("(max-width:740px)").matches ? 7.2 : 9.5);
    });
    observer.observe(element);
    cleanup(() => observer.disconnect());
  });
  const layout = computed(() =>
    masonry.value && view.value === "wall" && width.value
      ? arrange(items.value, width.value, (base.value * size.value) / 100)
      : null,
  );
  const settings = { wall, layout, collapsed, masonry, model, dimensions, hearts, size, reset };
  provide(displayKey, settings);
  return settings;
}

// Place the next item in the shortest column. Keep DOM and tab order unchanged.
export function arrange(items: GalleryItem[], width: number, minWidth: number) {
  const gap = 4;
  const columns = Math.max(1, Math.floor((width + gap) / (minWidth + gap)));
  const columnWidth = (width - gap * (columns - 1)) / columns;
  const heights: number[] = Array(columns).fill(0);
  const cells = items.map((item) => {
    const top = Math.min(...heights);
    const col = heights.indexOf(top);
    const ratio = item.width && item.height ? item.height / item.width : 1;
    const height = Math.max(80, columnWidth * ratio);
    heights[col] += height + gap;
    return {
      top: top + "px",
      left: col * (columnWidth + gap) + "px",
      width: columnWidth + "px",
      height: height + "px",
    };
  });
  return { cells, height: Math.max(...heights) + "px" };
}
