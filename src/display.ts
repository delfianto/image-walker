import { computed, inject, provide, type Ref, type InjectionKey } from "vue";
import type { LibraryView } from "../shared/library";
import { preference } from "./preferences";

const displayKey: InjectionKey<ReturnType<typeof useDisplay>> = Symbol("display");
export function displaySettings() {
  return inject(displayKey)!;
}

export function useDisplay(view: Ref<LibraryView>) {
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
  const settings = { collapsed, masonry, model, dimensions, hearts, size, reset };
  provide(displayKey, settings);
  return settings;
}
