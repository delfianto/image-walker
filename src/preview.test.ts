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
