import { expect, test } from "bun:test";
import { galleryHref, isFolderRoute, readGalleryLocation } from "./gallery-route";

test("upgrades query-based folder links while retaining the view and filters", () => {
  const old = new URL(
    "http://localhost/?folder=reference%2Fdreamshaper&view=wall&type=video&model=model-a",
  );
  expect(galleryHref(readGalleryLocation(old))).toBe(
    "/folders/reference/dreamshaper?view=wall&type=video&model=model-a",
  );
});

test("round-trips nested folder names without collapsing distinct paths", () => {
  const state = {
    folder: "Reference/Studio 2.0 # Café",
    view: "folders" as const,
    filters: { prompt: "", facets: {} },
  };
  const href = galleryHref(state);
  expect(href).toBe("/folders/Reference/Studio%202.0%20%23%20Caf%C3%A9");
  expect(readGalleryLocation(new URL(href, "http://localhost"))).toEqual(state);
  expect(galleryHref({ ...state, folder: state.folder.toLowerCase() })).not.toBe(href);
  expect(isFolderRoute("/folders-backup/Reference")).toBe(false);
});

test("favorites preserve scoped view, prompt and facet choices in gallery links", () => {
  const link = new URL(
    "http://localhost/folders/a%20b?view=walk&favorite=1&type=image&q=castle&model=A&model=B",
  );
  const state = readGalleryLocation(link);
  expect(state.filters.favorite).toBe(true);
  expect(readGalleryLocation(new URL(galleryHref(state), link))).toEqual(state);
  state.filters.favorite = false;
  expect(galleryHref(state)).toBe("/folders/a%20b?view=walk&type=image&q=castle&model=A&model=B");
});

test("non-default roots survive a folder URL round trip", () => {
  const url = new URL("http://localhost/folders/My%20photos?root=two&view=wall&favorite=1");
  expect(galleryHref(readGalleryLocation(url))).toBe(url.pathname + url.search);
});

test("models view preserves folder scope and filters across URL round trips", () => {
  const url = new URL("http://localhost/folders/arena/1girl?view=models&favorite=1");
  const parsed = readGalleryLocation(url);
  expect(parsed.view).toBe("models");
  expect(parsed.folder).toBe("arena/1girl");
  expect(galleryHref(parsed)).toBe("/folders/arena/1girl?view=models&favorite=1");

  for (const view of ["collections", "prompts", "history", "duplicates", "analytics"] as const) {
    const pageUrl = new URL(`http://localhost/?view=${view}`);
    expect(readGalleryLocation(pageUrl).view).toBe(view);
    expect(galleryHref(readGalleryLocation(pageUrl))).toBe(`/?view=${view}`);
  }
});
