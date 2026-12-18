import { realpath } from "node:fs/promises";
import { resolve, join, relative, sep, isAbsolute } from "node:path";
import { LibraryError, openLibrary } from "./library";

interface Root {
  key: string;
  name: string;
  path?: string;
}
export async function registry(
  source: string | undefined,
  data: string,
  extra?: string,
  defaultName = "Library",
) {
  const roots: Root[] = [{ key: "main", name: defaultName, path: source }];
  const configured = extra ? JSON.parse(extra) : [];
  if (!Array.isArray(configured)) throw new Error("IMAGE_WALKER_LIBRARIES must be a JSON array.");
  for (const entry of configured) {
    if (
      !entry ||
      typeof entry.key !== "string" ||
      !/^[a-z][a-z0-9_-]{0,47}$/.test(entry.key) ||
      typeof entry.name !== "string" ||
      !entry.name.trim() ||
      typeof entry.path !== "string" ||
      !isAbsolute(entry.path) ||
      roots.some((r) => r.key === entry.key || r.name === entry.name.trim())
    )
      throw new Error("Each additional library needs a unique key, name and absolute path.");
    roots.push({ key: entry.key, name: entry.name.trim(), path: entry.path });
  }
  const canonical = async (path: string) => await realpath(path).catch(() => resolve(path));
  const base = await canonical(data);
  function contains(parent: string, child: string) {
    const rel = relative(parent, child);
    return rel !== ".." && !rel.startsWith(".." + sep) && !isAbsolute(rel);
  }
  const paths = [base];
  for (const entry of roots) {
    if (!entry.path) continue;
    entry.path = await canonical(entry.path);
    const path = entry.path;
    if (paths.some((other) => contains(other, path) || contains(path, other)))
      throw new Error("Library and data directories must not overlap.");
    paths.push(path);
  }
  const instances = new Map<string, ReturnType<typeof openLibrary>>();
  function get(key: string) {
    const root = roots.find((entry) => entry.key === key);
    if (!root) throw new LibraryError("This library is unavailable. Choose another library.", 404);
    let instance = instances.get(key);
    if (!instance) {
      instance = openLibrary(root.path, key === "main" ? base : join(base, "libraries", key));
      instances.set(key, instance);
      instance.catch(() => instances.delete(key));
    }
    return instance;
  }
  return { get, roots: roots.map(({ key, name }) => ({ key, name })) };
}
