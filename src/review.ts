import { computed, ref, onMounted, onUnmounted, type Ref } from "vue";
import type { GalleryItem } from "../shared/library";
import { preference } from "./preferences";
type Reference = Pick<GalleryItem, "path" | "revision">;
export function useReview(id: Ref<string>) {
  const enabled = preference<boolean>("recordReviews", false);
  const shortcuts = preference<boolean>("shortcuts", true);
  const key = computed(() => "slidebox.recent." + id.value);
  function history(): Reference[] {
    try {
      const list = JSON.parse(localStorage.getItem(key.value) ?? "[]");
      if (Array.isArray(list))
        return list
          .filter((i) => typeof i?.path === "string" && typeof i?.revision === "string")
          .slice(0, 50);
    } catch {
      /* Ignore unavailable browser data. */
    }
    return [];
  }
  const status = ref("");
  function remember({ path, revision }: Reference) {
    if (!enabled.value) return;
    try {
      localStorage.setItem(
        key.value,
        JSON.stringify(
          [{ path, revision }, ...history().filter((v) => v.path !== path)].slice(0, 50),
        ),
      );
    } catch {
      status.value = "History storage unavailable.";
    }
  }
  function clearHistory() {
    localStorage.removeItem(key.value);
  }
  return { enabled, shortcuts, remember, history, clearHistory, status };
}
export function useKeys(enabled: Ref<boolean>, run: (key: string, path?: string) => void) {
  function handle(event: KeyboardEvent) {
    const el = event.target;
    if (
      !enabled.value ||
      event.repeat ||
      event.isComposing ||
      event.altKey ||
      event.metaKey ||
      event.ctrlKey ||
      event.defaultPrevented ||
      !(el instanceof HTMLElement)
    )
      return;
    if (
      el.isContentEditable ||
      el.closest(
        "input,select,textarea,video,a,summary,[role=separator],dialog:not(.preview-dialog)",
      ) ||
      document.querySelector("dialog[open]:not(.preview-dialog)")
    )
      return;
    if (el.closest("button:not(.media-card):not([aria-label='Close preview'])")) return;
    const key = event.key.toLowerCase();
    if (!/^[fic1-5/]$/.test(key)) return;
    if (key === "/" && !document.querySelector("dialog[open]")) {
      event.preventDefault();
      document.getElementById("prompt-search")?.focus();
      return;
    }
    run(key, el.closest<HTMLElement>(".tile")?.dataset.path);
  }
  onMounted(() => window.addEventListener("keydown", handle));
  onUnmounted(() => window.removeEventListener("keydown", handle));
}
