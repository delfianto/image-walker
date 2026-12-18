import { libraryFetch } from "../shared/roots";
import { inject, provide, ref, type InjectionKey } from "vue";
import type { GalleryItem, FavoriteChange } from "../shared/library";

const key: InjectionKey<ReturnType<typeof provideFavorites>> = Symbol("favorites");
export function useFavorites() {
  return inject(key)!;
}

export function provideFavorites(
  currentId: () => string,
  applied: (items: GalleryItem[], state: boolean, bulk: boolean) => void,
) {
  const busy = ref(false);
  const failure = ref("");
  let retry = () => {};
  async function save(items: GalleryItem[], favorite: boolean, bulk = false) {
    if (busy.value) return;
    const libraryId = currentId();
    failure.value = "";
    busy.value = true;
    let committed = 0;
    try {
      while (committed < items.length) {
        const batch = items.slice(committed, committed + 100);
        const change: FavoriteChange = {
          libraryId,
          favorite,
          items: batch.map(({ path, revision }) => ({ path, revision })),
        };
        const response = await libraryFetch("/api/favorites", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(change),
        });
        if (!response.ok) throw new Error((await response.json()).message);
        if (libraryId !== currentId()) return;
        applied(batch, favorite, bulk);
        committed += batch.length;
      }
    } catch (error) {
      if (libraryId !== currentId()) return;
      const remaining = items.slice(committed);
      failure.value = `${(error as Error).message} ${committed} saved, ${Math.min(100, remaining.length)} unconfirmed, ${Math.max(0, remaining.length - 100)} unattempted.`;
      retry = () => {
        if (libraryId === currentId()) void save(remaining, favorite, bulk);
      };
    } finally {
      busy.value = false;
    }
  }
  const controls = { busy, failure, save, retry: () => retry() };
  provide(key, controls);
  return controls;
}
