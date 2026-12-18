<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type { GalleryItem } from "../shared/library";
import { provideNavigation, readLocation } from "./navigation";
import { useLibrary } from "./library";
import { usePins } from "./pins";
import { usePreview } from "./preview";
import { useSelection } from "./selection";
import { useDisplay } from "./display";
import { useKeys } from "./review";
import { provideWorkspace } from "./workspace";
import { provideFavorites } from "./favorites";
import GallerySidebar from "./components/GallerySidebar.vue";
import GalleryHeader from "./components/GalleryHeader.vue";
import GalleryResults from "./components/GalleryResults.vue";
import SelectionBar from "./components/SelectionBar.vue";
import MediaPreview from "./components/MediaPreview.vue";
import Comparison from "./components/Comparison.vue";
import Workspace from "./components/Workspace.vue";

const route = ref(readLocation());
const library = useLibrary(route, {
  async reconcile(id, signal) {
    await selection.reconcile(id, signal);
    await comparison.reconcile(id, signal);
  },
  refresh: () => refresh(),
});
const { libraryId, media, rootFolders, total, loading, next, loadingMore, loadMore } = library;
const { collapsed, size, hearts } = useDisplay(
  computed(() => route.value.view),
  media,
);
const selection = useSelection(media);
const { selected, notice, clear } = selection;
const comparison = usePins(library);
const { pins, labels, comparing, pin, removePin, openComparison } = comparison;
const viewer = usePreview(library);
const { navigate } = provideNavigation(route, library, viewer);
const {
  preview,
  previewIndex,
  sourceItem,
  nearby,
  openSource,
  openPreview,
  close,
  refresh,
  stepPreview,
  advanceSlide,
} = viewer;

const { panel, api, review } = provideWorkspace(
  libraryId,
  route,
  navigate,
  refresh,
  (item) => {
    panel.value = "";
    openSource(item);
  },
  (items) => {
    panel.value = "";
    void openComparison(items);
  },
);

watch(route, () => {
  clear(false);
  comparing.value = false;
});
watch(
  libraryId,
  () => {
    panel.value = "";
    clear(false);
    comparison.reset();
    failure.value = "";
  },
  { flush: "sync" },
);

const { save, busy, failure } = provideFavorites(
  () => libraryId.value,
  (batch, state, bulk) => {
    const revisions = new Map(batch.map((item) => [item.path, item.revision]));
    const matches = (item: GalleryItem) => revisions.get(item.path) === item.revision;
    for (const item of [...batch, ...pins.value, ...media.value, ...selected.values()])
      if (matches(item)) item.favorite = state;
    if (bulk) for (const item of selected.values()) if (matches(item)) selected.delete(item.path);
    if (!state && route.value.filters.favorite) {
      const current = preview.value;
      const before = media.value.length;
      media.value = media.value.filter((item) => !matches(item));
      total.value -= before - media.value.length;
      if (current && previewIndex.value >= 0)
        previewIndex.value = matches(current)
          ? Math.min(previewIndex.value, media.value.length - 1)
          : media.value.indexOf(current);
      if (next.value) void loadMore();
    }
  },
);
useKeys(review.shortcuts, (key, path) => {
  const item = preview.value ?? media.value.find((i) => i.path === path);
  if (!item) return;
  const report = (value: string) => {
    if (preview.value) review.status.value = value;
    else notice.value = value;
  };
  if (key === "i" && preview.value)
    document.querySelector<HTMLButtonElement>(".preview-detail-toggle")?.click();
  if (key === "f" && !busy.value)
    void save([item], !item.favorite).then(() =>
      report(failure.value || (item.favorite ? "Favorited" : "Removed favorite")),
    );
  if (key === "c" && item.kind === "image") {
    pin(item);
    report(pins.value.length + " pinned");
  }
  if (/^[1-5]$/.test(key)) {
    const stars = Number(key);
    void api("rate", { items: [{ path: item.path, revision: item.revision }], stars })
      .then(() => {
        item.rating = stars;
        report("Rated " + stars + " stars");
        if (
          route.value.filters.rating ||
          route.value.filters.rules?.some((r) => r.field === "rating")
        ) {
          refresh();
        }
      })
      .catch((e) => report(e.message));
  }
});
</script>

<template>
  <a class="skip-link" href="#library-content">Skip to library</a>
  <div
    class="app-layout"
    :class="{ collapsed, 'hide-hearts': !hearts }"
    :style="{ '--density': size / 100 }"
  >
    <GallerySidebar :root-folders="rootFolders" :selected="selected" />
    <main
      id="library-content"
      tabindex="-1"
      class="main-content"
      :class="{ 'is-wall': route.view === 'wall' }"
      :aria-busy="loading"
    >
      <GalleryHeader :library="library" :show-favorite-error="!preview && !comparing" />
      <GalleryResults :library="library" :selection="selection" @open="openPreview" />
      <SelectionBar :selection="selection" :comparison="comparison" />
    </main>
  </div>
  <Workspace />
  <MediaPreview
    :item="preview"
    :pins="pins"
    :advance="advanceSlide"
    @pin="pin"
    :nearby="nearby"
    :position="sourceItem ? 1 : previewIndex + 1"
    :total="sourceItem ? 1 : total"
    :previous="previewIndex > 0"
    :next="!sourceItem && (previewIndex + 1 < media.length || (Boolean(next) && !loadingMore))"
    @close="close"
    @step="stepPreview"
    @select="openPreview"
  />
  <Comparison
    v-if="comparing"
    :items="pins"
    :labels="labels"
    @remove="removePin"
    @close="comparing = false"
  />
</template>
