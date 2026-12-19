import { Database } from "bun:sqlite";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, realpath, rename, rm, stat } from "node:fs/promises";
import { extname, join, relative, resolve, sep } from "node:path";
import sharp from "sharp";
import {
  hasMediaFilters,
  type FacetKind,
  type LibraryPage,
  type GalleryItem,
  type FavoriteChange,
  type LibraryView,
  type MediaFilters,
  type MediaItem,
} from "../shared/library";
import { openWorkspace } from "./workspace";
import {
  membershipValue,
  ratingValue,
  favoriteMatch,
  mediaPredicate,
  openGenerationIndex,
} from "./generation-index";
import { mediaInspection, mediaVersion } from "./metadata";
import { resolveModelPreviewFile } from "./models";
import { comfyRemotePreview } from "./comfy";
import { videoCapabilities, videoPoster } from "./video";

const images = new Set([".jpg", ".jpeg", ".png", ".webp", ".avif", ".gif", ".tiff", ".tif"]);
const videos = new Set([".mp4", ".webm", ".m4v", ".mov"]);
const pageSize = 60;
const rescanAfterMs = 60_000;
const maxThumbnailJobs = 8;
const maxCachedThumbnails = 15_000;

type Directory = { path: string; name: string; parent: string | null };
type Cursor = Pick<MediaItem, "folder" | "modified" | "path">;
type IndexedMedia = MediaItem & { version: string };

function isWithin(root: string, path: string) {
  const location = relative(root, path);
  return location === "" || (location !== ".." && !location.startsWith(`..${sep}`));
}

function preferredCover(candidate: MediaItem, current: MediaItem | null) {
  if (!current) return true;
  if (candidate.kind !== current.kind) return candidate.kind === "image";
  return candidate.modified > current.modified;
}

function readCursor(value: string | null, id: string): Cursor | null {
  if (!value) return null;
  try {
    const { folder, modified, path, libraryId } = JSON.parse(
      Buffer.from(value, "base64url").toString(),
    );
    if (
      libraryId === id &&
      typeof folder === "string" &&
      typeof path === "string" &&
      Number.isFinite(modified)
    ) {
      return { folder, modified, path };
    }
  } catch {
    // Invalid offsets are rejected by the caller.
  }
  return null;
}

export class LibraryError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function openLibrary(source: string | undefined, storage: string) {
  await mkdir(storage, { recursive: true });
  const dataPath = await realpath(storage);
  const cachePath = join(dataPath, "thumbnails");
  await mkdir(cachePath, { recursive: true });
  const db = new Database(join(dataPath, "library.sqlite"), { create: true, strict: true });
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS libraries (root TEXT PRIMARY KEY, id TEXT UNIQUE NOT NULL);
    CREATE TABLE IF NOT EXISTS library_root (root TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS folders (
      path TEXT PRIMARY KEY, name TEXT NOT NULL, parent TEXT, seen INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS folder_previews (
      path TEXT PRIMARY KEY, count INTEGER NOT NULL, cover TEXT, seen INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS folder_parent ON folders(parent, name);
    CREATE TABLE IF NOT EXISTS media (
      path TEXT PRIMARY KEY, name TEXT NOT NULL, folder TEXT NOT NULL,
      kind TEXT NOT NULL, modified REAL NOT NULL, bytes INTEGER NOT NULL, seen INTEGER NOT NULL,
      file_version TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS media_order ON media(folder, modified DESC, path);
    CREATE INDEX IF NOT EXISTS media_wall_order ON media(modified DESC, path);
    CREATE INDEX IF NOT EXISTS media_kind ON media(kind);
  `);

  if (
    !db
      .query<{ name: string }, []>("PRAGMA table_info(media)")
      .all()
      .some(({ name }) => name === "file_version")
  ) {
    db.exec("ALTER TABLE media ADD COLUMN file_version TEXT NOT NULL DEFAULT ''");
  }
  db.transaction(() => {
    db.exec(`CREATE TABLE IF NOT EXISTS favorites (
      library_id TEXT NOT NULL REFERENCES libraries(id), path TEXT NOT NULL, version TEXT NOT NULL,
      updated INTEGER NOT NULL, PRIMARY KEY(library_id,path,version)
    ) WITHOUT ROWID`);
    if (!db.query<{ user_version: number }, []>("PRAGMA user_version").get()!.user_version)
      db.exec("PRAGMA user_version=1");
  }).immediate();
  const generationIndex = openGenerationIndex(db);
  const workspace = openWorkspace(db, libraryId, revision, ensureCurrent, original);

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
    (root: string, directories: Directory[], items: IndexedMedia[], seen: number) => {
      db.query("INSERT OR IGNORE INTO libraries VALUES (?, ?)").run(root, randomUUID());
      if (rootRecord.get()?.root !== root) {
        db.exec(
          "DELETE FROM media; DELETE FROM folders; DELETE FROM folder_previews; DELETE FROM library_root",
        );
        db.query("INSERT INTO library_root VALUES (?)").run(root);
      }
      const previews = new Map<string, { count: number; cover: MediaItem | null }>();
      for (const folder of directories) previews.set(folder.path, { count: 0, cover: null });
      for (const item of items) {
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
      for (const item of items) {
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
      db.query("DELETE FROM media WHERE seen != ?").run(seen);
      db.query("DELETE FROM folders WHERE seen != ?").run(seen);
      db.query("DELETE FROM folder_previews WHERE seen != ?").run(seen);
    },
  );

  let activeScan: Promise<void> | undefined;
  let lastScan = 0;
  let root: string | undefined;
  const prefetched = new Set<string>();

  function prefetchVisibleItems(items: MediaItem[]) {
    const currentRoot = root;
    if (!currentRoot) return;
    for (const item of items.slice(0, 12)) {
      if (item.kind !== "image") continue;
      const key = `${item.path}:${item.modified}:${item.bytes}`;
      if (prefetched.has(key)) continue;
      prefetched.add(key);
      void mediaInspection(join(currentRoot, item.path), item.name, item.kind).catch(() => {});
    }
  }

  async function refresh(force: boolean) {
    if (!source) throw new LibraryError("No media folder has been configured.", 503);
    const scanStarted = Math.max(Date.now(), lastScan + 1);
    const currentRoot = await realpath(source).catch(() => {
      throw new LibraryError("The configured media folder is unavailable.", 503);
    });
    if (isWithin(currentRoot, dataPath)) {
      throw new LibraryError("The media folder and gallery data directory must be separate.", 503);
    }
    const directories: Directory[] = [{ path: "", name: "Library", parent: null }];
    const items: IndexedMedia[] = [];
    for (const folder of directories) {
      try {
        const entries = await readdir(join(currentRoot, folder.path), { withFileTypes: true });
        for (const entry of entries) {
          if (entry.name.startsWith(".")) continue;
          const path = join(folder.path, entry.name);
          if (entry.isDirectory()) {
            directories.push({ path, name: entry.name, parent: folder.path });
            continue;
          }
          const extension = extname(entry.name).toLowerCase();
          if (!entry.isFile() || (!images.has(extension) && !videos.has(extension))) continue;
          try {
            const info = await stat(join(currentRoot, path));
            if (!info.isFile()) continue;
            items.push({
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
        }
      } catch (error) {
        if (folder.path === "" || (error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        // A directory was removed during the walk. Its contents can be picked up on the next scan.
      }
    }
    writeSnapshot.immediate(currentRoot, directories, items, scanStarted);
    root = currentRoot;
    lastScan = scanStarted;
    if (force) generationIndex.retryFailed();
    generationIndex.schedule(currentRoot);
  }

  function ensureCurrent(force = false) {
    if (activeScan) return activeScan;
    if (!force && root && Date.now() - lastScan < rescanAfterMs) return Promise.resolve();
    activeScan = refresh(force).finally(() => {
      activeScan = undefined;
    });
    return activeScan;
  }

  function libraryId() {
    return db
      .query<{ id: string }, []>("SELECT id FROM libraries JOIN library_root USING(root)")
      .get()!.id;
  }

  function revision(version: string) {
    return createHash("sha256").update(version).digest("base64url");
  }

  async function revisions(paths: string[]) {
    if (paths.length > 100) throw new LibraryError("Too many items.", 413);
    await ensureCurrent();
    const id = libraryId();
    const revisions = await Promise.all(
      paths.map(async (path) => {
        try {
          const { file } = await original(path);
          return revision(mediaVersion(await stat(file)));
        } catch {
          return null;
        }
      }),
    );
    return { libraryId: id, revisions };
  }

  const updateFavorites = db.transaction(({ libraryId: id, items, favorite }: FavoriteChange) => {
    if (id !== libraryId()) throw new LibraryError("Library changed. Refresh and try again.", 409);
    const lookup = db.query<{ file_version: string }, [string]>(
      "SELECT file_version FROM media WHERE path=?",
    );
    for (const { path, revision: expected } of items) {
      const row = lookup.get(path);
      if (!row || revision(row.file_version) !== expected)
        throw new LibraryError("Files changed. Refresh and select them again.", 409);
      if (favorite)
        db.query("INSERT OR IGNORE INTO favorites VALUES(?,?,?,?)").run(
          id,
          path,
          row.file_version,
          Date.now(),
        );
      else
        db.query("DELETE FROM favorites WHERE library_id=? AND path=? AND version=?").run(
          id,
          path,
          row.file_version,
        );
    }
    return { favorite, paths: items.map((item) => item.path) };
  });
  async function setFavorites(change: FavoriteChange) {
    await ensureCurrent();
    return updateFavorites.immediate(change);
  }

  const findMedia = db.query<MediaItem, [string]>(
    "SELECT path, name, folder, kind, modified, bytes FROM media WHERE path = ?",
  );
  const findFolder = db.query<{ path: string }, [string]>(
    "SELECT path FROM folders WHERE path = ?",
  );
  const subfolders = db.query<
    { path: string; name: string; count: number; cover: string | null },
    [string]
  >(`
    SELECT f.path, f.name, p.count, p.cover FROM folders f
    JOIN folder_previews p ON p.path = f.path
    WHERE f.parent = ? ORDER BY f.name COLLATE NOCASE, f.path
  `);

  async function browse(
    folder: string,
    view: LibraryView,
    cursorValue: string | null,
    refresh: boolean,
    filters: MediaFilters,
  ): Promise<LibraryPage> {
    await ensureCurrent(refresh);
    if (!findFolder.get(folder)) throw new LibraryError("This folder could not be found.", 404);
    const cursor = readCursor(cursorValue, libraryId());
    if (cursorValue && !cursor) throw new LibraryError("This page could not be loaded.", 400);
    const filtered = hasMediaFilters(filters);
    const predicate = mediaPredicate(folder, view !== "folders" || filtered, filters);
    const wall = view === "wall";
    const after =
      "(modified < $afterModified OR (modified = $afterModified AND path > $afterPath))";
    const untilCursor = wall
      ? `($afterPath IS NULL OR ${after})`
      : `($afterPath IS NULL OR folder > $afterFolder OR (folder = $afterFolder AND ${after}))`;
    const order = wall ? "modified DESC, path" : "folder, modified DESC, path";
    const items = db
      .query<GalleryItem, Record<string, string | number | null>>(`
      SELECT path, name, folder, kind, modified, bytes, file_version AS revision, ${favoriteMatch} AS favorite,
      ${ratingValue} AS rating,
      ${membershipValue} AS groups,
      json_extract(summary.settings,'$.width') AS width,
      json_extract(summary.settings,'$.height') AS height,
      json_extract(summary.settings,'$.model') AS model
      FROM media LEFT JOIN (SELECT path AS summary_path,settings FROM generation_metadata) summary
      ON summary.summary_path=media.path WHERE ${predicate.sql}
      AND ${untilCursor}
      ORDER BY ${order} LIMIT $limit
    `)
      .all({
        ...predicate.values,
        ...(wall ? {} : { afterFolder: cursor?.folder ?? null }),
        afterModified: cursor?.modified ?? 0,
        afterPath: cursor?.path ?? null,
        limit: pageSize + 1,
      });
    const hasNext = items.length > pageSize;
    if (hasNext) items.pop();
    for (const item of items) {
      item.groups = JSON.parse(String(item.groups));
      item.revision = revision(item.revision);
      item.favorite = Boolean(item.favorite);
    }
    prefetchVisibleItems(items);
    const last = items.at(-1);
    const next =
      hasNext && last
        ? Buffer.from(
            JSON.stringify({
              libraryId: libraryId(),
              folder: last.folder,
              modified: last.modified,
              path: last.path,
            }),
          ).toString("base64url")
        : null;
    return {
      folder,
      libraryId: libraryId(),
      location: resolve(source ?? "", folder),
      folders:
        view !== "folders" || cursor || filtered
          ? []
          : subfolders.all(folder).map(({ cover, ...entry }) => ({
              ...entry,
              cover: cover ? findMedia.get(cover) : null,
            })),
      items,
      next,
      total:
        db
          .query<{ count: number }, Record<string, string | number | null>>(
            `SELECT count(*) AS count FROM media WHERE ${predicate.sql}`,
          )
          .get(predicate.values)?.count ?? 0,
      generationIndex: generationIndex.status(),
    };
  }

  async function facets(folder: string, kind: FacetKind, search: string, filters: MediaFilters) {
    await ensureCurrent();
    if (!findFolder.get(folder)) throw new LibraryError("This folder could not be found.", 404);
    return generationIndex.options(folder, kind, search, filters);
  }

  async function indexStatus() {
    await ensureCurrent();
    return generationIndex.status();
  }

  async function original(path: string) {
    if (!root) await ensureCurrent();
    const item = findMedia.get(path);
    if (!item || !root) throw new LibraryError("This file could not be found.", 404);
    const file = await realpath(resolve(root, item.path)).catch(() => null);
    if (!file || !isWithin(root, file) || file !== join(root, item.path)) {
      throw new LibraryError("This file could not be found.", 404);
    }
    return { item, file };
  }

  const pending = new Map<string, Promise<string>>();
  const active = new Set<Promise<void>>();
  let cacheWrites = 0;

  async function trimCache() {
    const entries = await readdir(cachePath);
    const thumbnails = entries.filter((entry) => entry.endsWith(".webp"));
    if (thumbnails.length <= maxCachedThumbnails) return;
    const files = await Promise.all(
      thumbnails.map(async (entry) => {
        const path = join(cachePath, entry);
        return { path, modified: (await stat(path).catch(() => null))?.mtimeMs ?? 0 };
      }),
    );
    files.sort((left, right) => left.modified - right.modified);
    await Promise.all(
      files.slice(0, files.length - maxCachedThumbnails).map(({ path }) =>
        Bun.file(path)
          .delete()
          .catch(() => {}),
      ),
    );
  }

  async function buildThumbnail(file: string, item: MediaItem, destination: string) {
    if (await Bun.file(destination).exists()) return destination;
    while (active.size >= maxThumbnailJobs) await Promise.race(active);
    const work = async () => {
      const output =
        item.kind === "video"
          ? await videoPoster(
              file,
              (await mediaInspection(file, item.name, "video").catch(() => null))?.details.duration,
            )
          : await sharp(file)
              .rotate()
              .resize(480, 480, { fit: "inside", withoutEnlargement: true })
              .webp({ quality: 80 })
              .toBuffer();
      const staging = `${destination}.${randomUUID()}.tmp`;
      try {
        await Bun.write(staging, output);
        await rename(staging, destination);
      } finally {
        await rm(staging, { force: true });
      }
    };
    const job = work();
    const finished = job.catch(() => {});
    active.add(finished);
    try {
      await job;
      if (cacheWrites++ % 512 === 0) void trimCache().catch(console.error);
      return destination;
    } finally {
      active.delete(finished);
    }
  }

  async function thumbnail(path: string) {
    const { item, file } = await original(path);
    if (item.kind === "video" && !videoCapabilities.poster) {
      throw new LibraryError("Video thumbnails require FFmpeg on the server.", 503);
    }
    const info = await stat(file);
    const hash = createHash("sha256")
      .update(
        JSON.stringify(
          item.kind === "video"
            ? ["video-poster-v1", file, mediaVersion(info)]
            : [file, mediaVersion(info), 480, 80],
        ),
      )
      .digest("hex");
    const destination = join(cachePath, `${hash}.webp`);
    let job = pending.get(destination);
    if (!job) {
      job = buildThumbnail(file, item, destination)
        .catch(() => {
          throw new LibraryError("This thumbnail could not be opened.", 422);
        })
        .finally(() => {
          pending.delete(destination);
        });
      pending.set(destination, job);
    }
    return job;
  }

  async function modelPreview(
    comfyFolder: string,
    relativeFile: string,
  ): Promise<{ file: string } | { bytes: ArrayBuffer; contentType: string }> {
    const localFile = await resolveModelPreviewFile(comfyFolder, relativeFile);
    if (localFile) {
      const info = await stat(localFile);
      const hash = createHash("sha256")
        .update(JSON.stringify(["model-preview-v1", localFile, mediaVersion(info), 480, 80]))
        .digest("hex");
      const destination = join(cachePath, `${hash}.webp`);
      let job = pending.get(destination);
      if (!job) {
        const syntheticItem: MediaItem = {
          path: relativeFile,
          name: relativeFile,
          folder: comfyFolder,
          kind: "image",
          modified: info.mtimeMs,
          bytes: info.size,
        };
        job = buildThumbnail(localFile, syntheticItem, destination)
          .catch(() => {
            throw new LibraryError("Model preview could not be opened.", 422);
          })
          .finally(() => {
            pending.delete(destination);
          });
        pending.set(destination, job);
      }
      return { file: await job };
    }
    const remote = await comfyRemotePreview(comfyFolder, relativeFile);
    if (remote) return remote;
    throw new LibraryError("No preview image is available for this model.", 404);
  }

  return {
    workspace,
    setFavorites,
    revisions,
    browse,
    facets,
    indexStatus,
    original,
    thumbnail,
    modelPreview,
  };
}
