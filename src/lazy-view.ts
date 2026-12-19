import { defineAsyncComponent, h, type Component } from "vue";

export function lazyView<T extends Component>(loader: () => Promise<{ default: T }>) {
  return defineAsyncComponent<T>({
    loader,
    loadingComponent: () => h("p", { class: "notice", role: "status" }, "Loading view…"),
    errorComponent: () =>
      h(
        "p",
        { class: "notice", role: "alert" },
        "This view could not load. Reload the page to try again.",
      ),
  });
}
