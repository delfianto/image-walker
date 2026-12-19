import { similarityStore } from "./similarity";
import type { Database } from "bun:sqlite";
import type { Group, MediaItem } from "../shared/library";
import { visualJobs } from "./visual";
import { promptStore } from "./prompts";
import { favoriteMatch, membershipValue, ratingValue } from "./generation-index";
import { analytics } from "./analytics";
import { comfyViewMetadata } from "./comfy";
import { inventory, readLocalSafetensorsHeader } from "./models";
import { catalogModels, models, scope } from "./explore";
import { LibraryError } from "./library";

export function invalid(message = "Invalid library request."): never {
  throw new LibraryError(message, 400);
}
export function text(value: unknown, max = 80) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.trim().length > max ||
    value.includes("\0")
  )
    invalid(`Enter a name between 1 and ${max} characters.`);
  return value.trim().normalize("NFC");
}
export function openWorkspace(
  db: Database,
  libraryId: () => string,
  revision: (v: string) => string,
  ensure: () => Promise<void>,
  original: (path: string) => Promise<{ file: string; item: MediaItem }>,
  waitForWriter: () => Promise<void> | undefined,
) {
  db.transaction(() =>
    db.exec(`
 CREATE TABLE IF NOT EXISTS searches(library_id TEXT REFERENCES libraries(id),id TEXT PRIMARY KEY,name TEXT,smart INTEGER,href TEXT,version INTEGER);
 CREATE TABLE IF NOT EXISTS groups(id TEXT PRIMARY KEY,library_id TEXT NOT NULL REFERENCES libraries(id),kind TEXT NOT NULL,name TEXT NOT NULL,normalized TEXT NOT NULL,UNIQUE(library_id,kind,normalized));
 CREATE TABLE IF NOT EXISTS memberships(group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,path TEXT NOT NULL,version TEXT NOT NULL,PRIMARY KEY(group_id,path,version)) WITHOUT ROWID;
 CREATE INDEX IF NOT EXISTS membership_path ON memberships(path,version);
 CREATE TABLE IF NOT EXISTS ratings(library_id TEXT NOT NULL REFERENCES libraries(id),path TEXT NOT NULL,version TEXT NOT NULL,stars INTEGER NOT NULL CHECK(stars BETWEEN 1 AND 5),PRIMARY KEY(library_id,path,version)) WITHOUT ROWID;
 `),
  ).immediate();
  function checked(item: unknown) {
    if (
      !item ||
      typeof item !== "object" ||
      !("path" in item) ||
      !("revision" in item) ||
      typeof item.path !== "string"
    )
      invalid();
    const row = db
      .query<{ version: string }, [string]>(
        "SELECT file_version AS version FROM media WHERE path=?",
      )
      .get(item.path);
    if (!row || revision(row.version) !== item.revision)
      throw new LibraryError("File changed. Refresh and select again.", 409);
    return { path: item.path, version: row.version };
  }
  const lookup = db.query<
    MediaItem & { favorite: number; rating: number; groups: string },
    [string, string]
  >(
    `SELECT path,name,folder,kind,modified,bytes,(SELECT width FROM image_sizes WHERE path=media.path) AS width,(SELECT height FROM image_sizes WHERE path=media.path) AS height,${favoriteMatch} AS favorite,${ratingValue} AS rating,${membershipValue} AS groups FROM media WHERE path=? AND file_version=?`,
  );
  function resolve(path: string, version: string) {
    const item = lookup.get(path, version);
    return item
      ? {
          ...item,
          groups: JSON.parse(item.groups) as string[],
          revision: revision(version),
          favorite: !!item.favorite,
        }
      : null;
  }
  const similarity = similarityStore(db, original, resolve, checked, waitForWriter);
  const duplicates = visualJobs(db, original, resolve, waitForWriter);
  const prompts = promptStore(db, checked, original, resolve, waitForWriter);
  const change = db.transaction((id: string, input: Record<string, unknown>) => {
    const { action, kind, items } = input;
    if (action === "searches")
      return db
        .query("SELECT id,name,smart,href,version FROM searches WHERE library_id=? ORDER BY name")
        .all(id);
    if (action === "removeSearch") {
      db.query("DELETE FROM searches WHERE library_id=? AND id=?").run(id, text(input.key));
      return {};
    }
    if (action === "saveSearch") {
      const href = text(input.href, 12000);
      if (!/^\/(?:folders(?:\/[^?]*)?)?(?:\?.*)?$/.test(href)) invalid();
      const key = input.key ? text(input.key) : crypto.randomUUID();
      db.query(
        "INSERT INTO searches VALUES(?,?,?,?,?,1) ON CONFLICT(id) DO UPDATE SET name=excluded.name,href=excluded.href,smart=excluded.smart WHERE searches.library_id=excluded.library_id",
      ).run(id, key, text(input.name), Number(!!input.smart), href);
      return {};
    }
    if (action === "groups") {
      const rows = db
        .query<
          Omit<Group, "cover"> & { path: string | null },
          [string]
        >(`SELECT g.id,g.name,g.kind,count(media.path) AS count,min(media.path) AS path
     FROM groups g LEFT JOIN memberships m ON g.id=m.group_id
     LEFT JOIN media ON media.path=m.path AND media.file_version=m.version
     WHERE g.library_id=? GROUP BY g.id ORDER BY g.normalized`)
        .all(id);
      const cover = db.query<MediaItem, [string]>(
        "SELECT path,name,folder,kind,modified,bytes FROM media WHERE path=?",
      );
      return rows.map(({ path, ...row }) => ({ ...row, cover: path ? cover.get(path) : null }));
    }
    const group = typeof input.group === "string" ? input.group : "";
    if (
      action !== "create" &&
      action !== "rate" &&
      !db.query("SELECT id FROM groups WHERE id=? AND library_id=?").get(group, id)
    )
      invalid("Choose an existing tag or collection.");
    if (action === "create" || action === "rename") {
      if (kind !== "tag" && kind !== "collection") invalid();
      const name = text(input.name),
        key = name.toLowerCase();
      if (
        db
          .query("SELECT 1 FROM groups WHERE library_id=? AND kind=? AND normalized=? AND id<>?")
          .get(id, kind, key, action === "create" ? "" : group)
      )
        invalid("This name is already in use.");
      if (action === "create")
        db.query("INSERT INTO groups VALUES(?,?,?,?,?)").run(
          crypto.randomUUID(),
          id,
          kind,
          name,
          key,
        );
      else
        db.query("UPDATE groups SET name=?,normalized=? WHERE id=? AND kind=?").run(
          name,
          key,
          group,
          kind,
        );
    } else if (action === "delete") {
      db.query("DELETE FROM groups WHERE id=?").run(group);
    } else {
      if (!Array.isArray(items) || items.length < 1 || items.length > 100)
        invalid("Choose 1–100 items per batch.");
      for (const item of items) {
        const { path, version } = checked(item);
        if (action === "rate") {
          const stars = input.stars;
          if (typeof stars !== "number" || !Number.isInteger(stars) || stars < 0 || stars > 5)
            invalid();
          if (stars)
            db.query("INSERT OR REPLACE INTO ratings VALUES(?,?,?,?)").run(
              id,
              path,
              version,
              stars,
            );
          else
            db.query("DELETE FROM ratings WHERE library_id=? AND path=? AND version=?").run(
              id,
              path,
              version,
            );
        } else if (action === "add")
          db.query("INSERT OR IGNORE INTO memberships VALUES(?,?,?)").run(group, path, version);
        else if (action === "remove")
          db.query("DELETE FROM memberships WHERE group_id=? AND path=? AND version=?").run(
            group,
            path,
            version,
          );
        else invalid();
      }
    }
    return { ok: true };
  });
  return async function workspace(body: unknown) {
    if (!body || typeof body !== "object") invalid();
    const input = body as Record<string, unknown>;
    await ensure();
    const id = libraryId();
    if (input.libraryId !== id) throw new LibraryError("Library changed. Reload this page.", 409);
    if (
      typeof input.action === "string" &&
      [
        "transfer",
        "listPrompts",
        "readPrompt",
        "savePrompt",
        "deletePrompt",
        "editPrompt",
      ].includes(input.action)
    )
      return prompts(id, input);
    if (input.action === "resolve") {
      if (!Array.isArray(input.items) || input.items.length > 50) invalid();
      return input.items.flatMap((item) => {
        try {
          const row = checked(item);
          return resolve(row.path, row.version) ?? [];
        } catch {
          return [];
        }
      });
    }
    if (input.action === "similarity") return similarity(id, input);
    if (input.action === "duplicates") return duplicates(id, input);
    if (input.action === "folderTree") {
      return db
        .query<{ path: string; name: string; parent: string; count: number }, []>(
          `SELECT f.path, f.name, coalesce(f.parent, '') AS parent, p.count
           FROM folders f
           JOIN folder_previews p ON p.path = f.path
           WHERE f.path <> ''
           ORDER BY f.name COLLATE NOCASE, f.path`,
        )
        .all();
    }
    if (input.action === "analytics") return analytics(db, scope(input));
    if (input.action === "inventory") {
      const row = db
        .query<{ name: string; hash: string | null; url: string | null }, [string]>(
          "SELECT name,hash,url FROM indexed_models WHERE identity=? LIMIT 1",
        )
        .get(text(input.identity));
      if (!row) invalid("This reference is no longer indexed.");
      return inventory(row);
    }
    if (input.action === "models") return models(db, input);
    if (input.action === "modelCatalog") return catalogModels(db, input);
    if (input.action === "modelMetadata") {
      const folder = text(input.comfyFolder, 64);
      const filename = text(input.filename, 512);
      const info =
        (await comfyViewMetadata(folder, filename)) ??
        (await readLocalSafetensorsHeader(folder, filename));
      return { info };
    }
    return change.immediate(id, input);
  };
}
