import { expect, test } from "bun:test";
import { nextTick, ref } from "vue";
import type { GalleryItem } from "../shared/library";
import { usePreview } from "./preview";

function item(path: string, kind: GalleryItem["kind"] = "image"): GalleryItem {
  return {
    path,
    name: path,
    folder: "",
    kind,
    modified: 0,
    bytes: 1,
    favorite: false,
    revision: "1",
  };
}

function setup() {
  const media = ref([item("first.jpg"), item("clip.mp4", "video")]);
  const next = ref<string | null>("page2");
  const loading = ref(false);
  const viewer = usePreview({
    media,
    next,
    loading,
    loadMoreError: ref(""),
    async loadFolder() {
      loading.value = true;
    },
    async loadMore() {
      media.value.push(item("last.jpg"));
      next.value = null;
    },
  });
  return { media, loading, viewer };
}

test("a workspace preview stays isolated from gallery navigation and defers refresh until close", async () => {
  const { media, viewer, loading } = setup();
  viewer.openSource({ ...media.value[0] });
  expect(viewer.preview.value).toBe(media.value[0]);
  expect(viewer.nearby.value).toEqual([]);
  await viewer.stepPreview(1);
  expect(viewer.preview.value).toBe(media.value[0]);
  viewer.refresh();
  expect(loading.value).toBe(false);
  viewer.close();
  await nextTick();
  expect(loading.value).toBe(true);
  expect(viewer.preview.value).toBeNull();
});

test("slides skip videos across pages while manual navigation includes them", async () => {
  const { media, viewer } = setup();
  viewer.openPreview(media.value[0]);
  const signal = new AbortController().signal;
  expect(await viewer.advanceSlide(signal)).toBe("next");
  expect(viewer.preview.value?.path).toBe("last.jpg");
  expect(await viewer.advanceSlide(signal)).toBe("end");
  await viewer.stepPreview(-1);
  expect(viewer.preview.value?.kind).toBe("video");
});

test("closing during pagination prevents the next page from reopening the preview", async () => {
  const { media, viewer } = setup();
  viewer.openPreview(media.value[1]);
  const pending = viewer.stepPreview(1);
  viewer.close();
  await pending;
  expect(viewer.preview.value).toBeNull();
});

test("filmstrip stays bounded and keeps the current item visible at both edges", async () => {
  const { media, viewer } = setup();
  media.value = Array.from({ length: 60 }, (_, i) => item(i + ".jpg"));
  viewer.openPreview(media.value[0]);
  expect(viewer.nearby.value).toHaveLength(25);
  expect(viewer.nearby.value[0]).toBe(viewer.preview.value!);
  viewer.openPreview(media.value[30]);
  expect(viewer.nearby.value[12]).toBe(viewer.preview.value!);
  viewer.openPreview(media.value[59]);
  await nextTick();
  expect(viewer.nearby.value.at(-1)?.path).toBe("last.jpg");
  expect(viewer.nearby.value).toContain(viewer.preview.value!);
});

test("preview stepping waits for evicted neighbors and respects close during a read", async () => {
  const media = ref<(GalleryItem | undefined)[]>([undefined, item("current.jpg"), undefined]);
  const ready = Promise.withResolvers<void>();
  const viewer = usePreview({
    media,
    loading: ref(false),
    next: ref(null),
    loadMoreError: ref(""),
    async loadMore() {},
    async loadFolder() {},
    async show(indices) {
      if (indices.includes(0)) media.value[0] ??= item("previous.jpg");
      if (indices.includes(2)) {
        await ready.promise;
        media.value[2] ??= item("next.jpg");
      }
      return true;
    },
  });
  viewer.openPreview(media.value[1]!);
  await viewer.stepPreview(-1);
  expect(viewer.preview.value?.path).toBe("previous.jpg");
  await viewer.stepPreview(1);
  const step = viewer.stepPreview(1);
  viewer.close();
  ready.resolve();
  await step;
  expect(viewer.preview.value).toBeNull();
});
