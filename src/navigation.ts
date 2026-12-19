import { inject, provide, onMounted, onUnmounted, watch, type InjectionKey, type Ref } from "vue";
import { galleryHref, readGalleryLocation, type GalleryLocation } from "../shared/gallery-route";
import type { GalleryItem, MediaFilters } from "../shared/library";
import type { usePreview } from "./preview";
import type { Library } from "./library";

const key: InjectionKey<ReturnType<typeof provideNavigation>> = Symbol("navigation");
export function useNavigation() {
  return inject(key)!;
}

export function readLocation() {
  const url = new URL(location.href);
  const current = readGalleryLocation(url);
  const canonical = galleryHref(current);
  if (url.pathname + url.search !== canonical) {
    history.replaceState(history.state, "", canonical + url.hash);
  }
  return current;
}

export function provideNavigation(
  route: Ref<GalleryLocation>,
  library: Library,
  viewer: ReturnType<typeof usePreview>,
) {
  const { loading, media, next, loadingMore, loadMoreError, loadFolder, loadMore } = library;
  function folderHref(folder: string, view = route.value.view, filters = route.value.filters) {
    return galleryHref({ folder, view, filters });
  }

  function navigate(folder: string, view = route.value.view, filters = route.value.filters) {
    const href = folderHref(folder, view, filters);
    if (location.pathname + location.search === href) return;
    rememberScroll();
    if (history.state?.viewer) history.replaceState(null, "", href);
    else history.pushState(null, "", href);
    route.value = readLocation();
  }

  function followFolder(
    event: MouseEvent,
    folder: string,
    view = route.value.view,
    filters = route.value.filters,
  ) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    event.preventDefault();
    navigate(folder, view, filters);
  }

  function toggleFavorites() {
    updateFilters({ ...route.value.filters, favorite: !route.value.filters.favorite });
  }

  function updateFilters(filters: MediaFilters) {
    navigate(route.value.folder, route.value.view, filters);
  }

  function clearFilters() {
    updateFilters({ prompt: "", facets: {} });
  }

  let restoring = false;
  let scrollTimer: number | undefined;
  function rememberScroll() {
    window.clearTimeout(scrollTimer);
    if (!loading.value && !restoring && !history.state?.viewer)
      history.replaceState({ top: window.scrollY, count: media.value.length }, "");
  }
  function savePosition() {
    window.clearTimeout(scrollTimer);
    scrollTimer = window.setTimeout(rememberScroll, 160);
  }
  // One same-URL entry per viewing session. Stepping through images never
  // pushes another entry or reloads the gallery underneath the dialog.
  let lastViewed: GalleryItem | undefined;
  let lastIndex = -1;
  let standalone = false;
  watch(viewer.preview, (item, previous) => {
    if (item) {
      lastViewed = item;
      lastIndex = viewer.previewIndex.value;
      standalone = !!viewer.sourceItem.value;
      if (!history.state?.viewer) {
        rememberScroll();
        history.pushState({ ...history.state, viewer: true }, "");
      }
    } else if (previous && history.state?.viewer) {
      history.back();
    }
  });

  async function restoreLocation() {
    window.clearTimeout(scrollTimer);
    const location = readLocation();
    if (galleryHref(location) === galleryHref(route.value)) {
      if (history.state?.viewer && lastViewed) {
        if (standalone) viewer.openSource(lastViewed);
        else {
          const target = lastViewed;
          const index = lastIndex;
          if (!media.value[index]) await library.show([index], true);
          const item = media.value[index];
          if (
            history.state?.viewer &&
            lastViewed === target &&
            item?.path === target.path &&
            item.revision === target.revision
          )
            viewer.openPreview(item);
          else if (!viewer.preview.value) void library.show([], true);
        }
      } else viewer.close();
      return;
    }
    route.value = location;
  }

  onMounted(() => {
    history.scrollRestoration = "manual";
    window.addEventListener("scroll", savePosition);
    window.addEventListener("popstate", restoreLocation);
  });

  onUnmounted(() => {
    window.removeEventListener("scroll", savePosition);
    window.clearTimeout(scrollTimer);
    history.scrollRestoration = "auto";
    window.removeEventListener("popstate", restoreLocation);
  });

  watch(route, async (current) => {
    const position = history.state;
    restoring = !!position?.top;
    window.scrollTo({ top: 0 });
    await loadFolder(false, position?.count);
    if (route.value !== current || !restoring) return;
    while (
      next.value &&
      media.value.length < position.count &&
      !loadingMore.value &&
      !loadMoreError.value
    ) {
      await loadMore();
      if (route.value !== current) return;
    }
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (route.value !== current) return;
        window.scrollTo(0, position.top);
        restoring = false;
      }),
    );
  });

  const navigation = {
    route,
    navigate,
    folderHref,
    followFolder,
    toggleFavorites,
    updateFilters,
    clearFilters,
  };
  provide(key, navigation);
  return navigation;
}
