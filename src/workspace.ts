import { libraryFetch } from "../shared/roots";
import { useReview } from "./review";
import { inject, provide, ref, type InjectionKey, type Ref } from "vue";
import type { GalleryLocation } from "../shared/gallery-route";
import type { GalleryItem, MediaFilters, LibraryView, MediaGalleryView } from "../shared/library";

const key: InjectionKey<ReturnType<typeof provideWorkspace>> = Symbol("workspace");
export function useWorkspace() {
  return inject(key)!;
}
export function provideWorkspace(
  id: Ref<string>,
  route: Ref<GalleryLocation>,
  navigate: (folder: string, view?: LibraryView, filters?: MediaFilters) => void,
  refresh: () => void,
  source: (item: GalleryItem) => void,
  compare: (items: GalleryItem[]) => void,
) {
  const panel = ref("");
  const targets = ref<GalleryItem[]>([]);
  const error = ref("");
  const busy = ref(false);
  const focusedModel = ref("");
  const lastMediaView = ref<MediaGalleryView>("folders");
  const fullPageViews: Record<string, LibraryView> = {
    Models: "models",
    "Recently viewed": "history",
    Duplicates: "duplicates",
    Analytics: "analytics",
    Collections: "collections",
  };
  function open(name: string, items: GalleryItem[] = []) {
    error.value = "";
    targets.value = items;
    if (name === "Prompts" && !items.length) {
      panel.value = "";
      navigate(route.value.folder, "prompts", route.value.filters);
      return;
    }
    if (name === "Organize" && !items.length) {
      panel.value = "";
      navigate(route.value.folder, "collections", route.value.filters);
      return;
    }
    const pageView = fullPageViews[name];
    if (pageView) {
      panel.value = "";
      navigate(route.value.folder, pageView, route.value.filters);
      return;
    }
    panel.value = name;
  }
  function openModelInBrowser(queryOrIdentity: string) {
    panel.value = "";
    focusedModel.value = queryOrIdentity;
    navigate(route.value.folder, "models", route.value.filters);
  }
  async function api<T>(
    action: string,
    fields: Record<string, unknown> = {},
    signal?: AbortSignal,
  ): Promise<T> {
    const response = await libraryFetch("/api/workspace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...fields, action, libraryId: id.value }),
      signal,
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.message ?? "Action failed. Try again.");
    return data;
  }
  async function run(fn: () => Promise<void>) {
    if (busy.value) return;
    busy.value = true;
    error.value = "";
    try {
      await fn();
    } catch (e) {
      error.value = (e as Error).message;
    } finally {
      busy.value = false;
    }
  }
  const mediaGalleryViews = new Set<LibraryView>(["folders", "walk", "wall"]);
  function show(
    filters: MediaFilters,
    folder = route.value.folder,
    view: LibraryView = mediaGalleryViews.has(route.value.view)
      ? route.value.view
      : lastMediaView.value,
  ) {
    panel.value = "";
    navigate(folder, view, filters);
  }
  const context = {
    review: useReview(id),
    source,
    compare,
    id,
    route,
    panel,
    targets,
    error,
    busy,
    focusedModel,
    lastMediaView,
    open,
    openModelInBrowser,
    api,
    run,
    show,
    refresh,
  };
  provide(key, context);
  return context;
}
