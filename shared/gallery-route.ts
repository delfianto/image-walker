import { activeRoot } from "./roots";
import {
  readLibraryView,
  readMediaFilters,
  writeMediaFilters,
  type LibraryView,
  type MediaFilters,
} from "./library";

const folderPrefix = "/folders";

export interface GalleryLocation {
  root?: string;
  folder: string;
  view: LibraryView;
  filters: MediaFilters;
}

export function isFolderRoute(pathname: string) {
  return pathname === folderPrefix || pathname.startsWith(folderPrefix + "/");
}

function decodeSegment(segment: string) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function readGalleryLocation(url: URL): GalleryLocation {
  const { pathname, searchParams } = url;
  const folder = isFolderRoute(pathname)
    ? pathname.slice(folderPrefix.length).split("/").filter(Boolean).map(decodeSegment).join("/")
    : (searchParams.get("folder") ?? "");
  return {
    ...(searchParams.has("root") ? { root: searchParams.get("root")! } : {}),
    folder,
    view: readLibraryView(searchParams.get("view")),
    filters: readMediaFilters(searchParams),
  };
}

export function galleryHref({ folder, view, filters, root = activeRoot }: GalleryLocation) {
  const segments = folder.split("/").filter(Boolean).map(encodeURIComponent);
  const pathname = segments.length ? folderPrefix + "/" + segments.join("/") : "/";
  const query = new URLSearchParams();
  if (root && root !== "main") query.set("root", root);
  if (view !== "folders") query.set("view", view);
  writeMediaFilters(query, filters);
  return query.size ? pathname + "?" + query : pathname;
}
