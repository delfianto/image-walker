export interface RootChoice {
  key: string;
  name: string;
}
export const activeRoot =
  typeof window === "undefined"
    ? "main"
    : new URLSearchParams(window.location.search).get("root") || "main";
export function rooted(path: string, root = activeRoot) {
  if (root === "main") return path;
  return path + (path.includes("?") ? "&" : "?") + "root=" + encodeURIComponent(root);
}
export function libraryFetch(path: string, options?: RequestInit) {
  return fetch(rooted(path), options);
}
