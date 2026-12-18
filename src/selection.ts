import { libraryFetch } from "../shared/roots";
import { onMounted, onUnmounted, reactive, ref, type Ref } from "vue";
import type { GalleryItem } from "../shared/library";

export async function checkItems(items: GalleryItem[], libraryId: string, signal: AbortSignal) {
  const stale = new Set<string>();
  for (let i = 0; i < items.length; i += 50) {
    const batch = items.slice(i, i + 50);
    const params = new URLSearchParams();
    for (const item of batch) params.append("path", item.path);
    const response = await libraryFetch("/api/revisions?" + params, { signal });
    if (!response.ok) throw new Error("Could not check selected files. Try refreshing.");
    const data = await response.json();
    batch.forEach((item, index) => {
      if (data.libraryId !== libraryId || data.revisions[index] !== item.revision)
        stale.add(item.path);
    });
  }
  return stale;
}

export function useSelection(media: Ref<GalleryItem[]>) {
  const selected = reactive(new Map<string, GalleryItem>());
  const notice = ref("");
  let anchor = -1;
  let initiator: HTMLElement | null = null;
  function clear(restore = true) {
    if (selected.size) notice.value = "Selection cleared";
    selected.clear();
    anchor = -1;
    if (restore) initiator?.focus();
    initiator = null;
  }
  function toggle(item: GalleryItem, event: MouseEvent) {
    notice.value = "";
    if (!selected.size)
      initiator =
        (event.currentTarget as HTMLElement).closest(".tile")?.querySelector(".media-card") ?? null;
    const index = media.value.indexOf(item);
    if (event.shiftKey && anchor >= 0) {
      for (const entry of media.value.slice(Math.min(anchor, index), Math.max(anchor, index) + 1))
        selected.set(entry.path, entry);
    } else if (!selected.delete(item.path)) selected.set(item.path, item);
    anchor = selected.size ? index : -1;
  }
  function selectLoaded() {
    for (const item of media.value) selected.set(item.path, item);
  }
  async function reconcile(id: string, signal: AbortSignal) {
    anchor = -1;
    const removed = await checkItems([...selected.values()], id, signal);
    if (signal.aborted) return;
    for (const path of removed) selected.delete(path);
    if (removed.size)
      notice.value = `Removed ${removed.size} changed or missing items from selection.`;
  }
  function escape(e: KeyboardEvent) {
    if (e.key === "Escape" && selected.size && !document.querySelector("dialog[open]")) clear();
  }
  onMounted(() => window.addEventListener("keydown", escape));
  onUnmounted(() => window.removeEventListener("keydown", escape));
  return { selected, notice, toggle, clear, selectLoaded, reconcile };
}
