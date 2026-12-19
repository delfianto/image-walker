import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { readdir, realpath, lstat } from "node:fs/promises";
import { extname, join } from "node:path";
import type { MediaItem } from "../shared/library";
import { mediaVersion } from "./media-version";
import { forEachBounded } from "../shared/concurrency";
import { handleTask } from "./background";

const images = new Set([".jpg", ".jpeg", ".png", ".webp", ".avif", ".gif", ".tiff", ".tif"]);
const videos = new Set([".mp4", ".webm", ".m4v", ".mov"]);
type Directory = { path: string; name: string; parent: string | null };
type IndexedMedia = MediaItem & { version: string };

function preferredCover(candidate: MediaItem, current: MediaItem | null) {
  if (!current) return true;
  if (candidate.kind !== current.kind) return candidate.kind === "image";
  return candidate.modified === current.modified
    ? candidate.path < current.path
    : candidate.modified > current.modified;
}

handleTask(
  async ({
    database,
    currentRoot,
    scanStarted,
  }: {
    database: string;
    currentRoot: string;
    scanStarted: number;
  }) => {
    const directories: Directory[] = [{ path: "", name: "Library", parent: null }];
    const items = new Map<string, IndexedMedia>();
    for (const folder of directories) {
      try {
        const directory = join(currentRoot, folder.path);
        if (folder.path && (await realpath(directory)) !== directory) continue;
        const entries = await readdir(directory, { withFileTypes: true });
        await forEachBounded(entries, 16, async (entry) => {
          if (entry.name.startsWith(".")) return;
          const path = join(folder.path, entry.name);
          if (entry.isDirectory()) {
            directories.push({ path, name: entry.name, parent: folder.path });
            return;
          }
          const extension = extname(entry.name).toLowerCase();
          if (!entry.isFile() || (!images.has(extension) && !videos.has(extension))) return;
          try {
            const info = await lstat(join(currentRoot, path));
            if (!info.isFile()) return;
            items.set(path, {
              path,
              name: entry.name,
              folder: folder.path,
              kind: images.has(extension) ? "image" : "video",
              modified: info.mtimeMs,
              bytes: info.size,
              version: mediaVersion(info),
            });
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
          }
        });
      } catch (error) {
        if (folder.path === "" || (error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        // A directory was removed during the walk. Its contents can be picked up on the next scan.
      }
    }

    const db = new Database(database, { strict: true, readwrite: true });
    try {
      db.run("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");
      const rootRecord = db.query<{ root: string }, []>("SELECT root FROM library_root");
      const putFolder = db.query(`
    INSERT INTO folders VALUES (?, ?, ?, ?) ON CONFLICT(path) DO UPDATE SET
      name = excluded.name, parent = excluded.parent, seen = excluded.seen
  `);
      const putMedia = db.query(`
    INSERT INTO media (path, name, folder, kind, modified, bytes, seen, file_version)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(path) DO UPDATE SET
      modified = excluded.modified, bytes = excluded.bytes, seen = excluded.seen,
      file_version = excluded.file_version
  `);
      const putPreview = db.query(`
    INSERT INTO folder_previews VALUES (?, ?, ?, ?) ON CONFLICT(path) DO UPDATE SET
      count = excluded.count, cover = excluded.cover, seen = excluded.seen
  `);
      const writeSnapshot = db.transaction(
        (
          root: string,
          directories: Directory[],
          items: Map<string, IndexedMedia>,
          seen: number,
        ) => {
          db.query("INSERT OR IGNORE INTO libraries VALUES (?, ?)").run(root, randomUUID());
          if (rootRecord.get()?.root !== root) {
            db.run(
              "DELETE FROM media; DELETE FROM folders; DELETE FROM folder_previews; DELETE FROM library_root",
            );
            db.query("INSERT INTO library_root VALUES (?)").run(root);
          }
          const previews = new Map<string, { count: number; cover: MediaItem | null }>();
          for (const folder of directories) previews.set(folder.path, { count: 0, cover: null });
          for (const item of items.values()) {
            const preview = previews.get(item.folder);
            if (!preview) continue;
            preview.count++;
            if (preferredCover(item, preview.cover)) {
              preview.cover = item;
            }
          }
          // Process children first so each folder card represents its whole subtree.
          for (const folder of directories.toReversed()) {
            putFolder.run(folder.path, folder.name, folder.parent, seen);
            const preview = previews.get(folder.path);
            if (!preview) continue;
            putPreview.run(folder.path, preview.count, preview.cover?.path ?? null, seen);
            const parent = folder.parent === null ? undefined : previews.get(folder.parent);
            if (parent) {
              parent.count += preview.count;
              if (preview.cover && preferredCover(preview.cover, parent.cover)) {
                parent.cover = preview.cover;
              }
            }
          }
          // Consume the scan map after rolling up covers. Leave unchanged rows and
          // their secondary indexes untouched, even on a forced refresh.
          const removed: string[] = [];
          for (const { path, file_version } of db
            .query<{ path: string; file_version: string }, []>(
              "SELECT path,file_version FROM media",
            )
            .iterate()) {
            const current = items.get(path);
            if (!current) removed.push(path);
            else if (current.version === file_version) items.delete(path);
          }
          const remove = db.query("DELETE FROM media WHERE path = ?");
          for (const path of removed) remove.run(path);
          for (const item of items.values()) {
            putMedia.run(
              item.path,
              item.name,
              item.folder,
              item.kind,
              item.modified,
              item.bytes,
              seen,
              item.version,
            );
          }

          db.query("DELETE FROM folders WHERE seen != ?").run(seen);
          db.query("DELETE FROM folder_previews WHERE seen != ?").run(seen);
          return removed.length > 0 || items.size > 0;
        },
      );

      return writeSnapshot.immediate(currentRoot, directories, items, scanStarted);
    } finally {
      db.close();
    }
  },
);
