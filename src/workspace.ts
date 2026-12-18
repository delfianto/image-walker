import { libraryFetch } from "../shared/roots";
import { useReview } from "./review";
import { inject, provide, ref, type InjectionKey, type Ref } from "vue";
import type { GalleryItem, MediaFilters, LibraryView } from "../shared/library";
type Location = { folder: string; view: LibraryView; filters: MediaFilters };
const key: InjectionKey<ReturnType<typeof provideWorkspace>> = Symbol("workspace");
export function useWorkspace() {
  return inject(key)!;
}
export function provideWorkspace(
  id: Ref<string>,
  route: Ref<Location>,
  navigate: (folder: string, view?: LibraryView, filters?: MediaFilters) => void,
  refresh: () => void,
  source: (item: GalleryItem) => void,
  compare: (items: GalleryItem[]) => void,
) {
  const panel = ref("");
  const targets = ref<GalleryItem[]>([]);
  const error = ref("");
  const busy = ref(false);
  function open(name: string, items: GalleryItem[] = []) {
    error.value = "";
    targets.value = items;
    panel.value = name;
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
  function show(filters: MediaFilters, folder = route.value.folder, view = route.value.view) {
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
    open,
    api,
    run,
    show,
    refresh,
  };
  provide(key, context);
  return context;
}
