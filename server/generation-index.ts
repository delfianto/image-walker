import type { Database } from "bun:sqlite";
import { realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  facetKinds,
  type FacetKind,
  type FacetOption,
  type GenerationDetails,
  type GenerationIndexStatus,
  type MediaFilters,
  type MediaItem,
} from "../shared/library";
import { prefetchCivitaiModels } from "./civitai";
import { bucketPredicate } from "./analytics";
import { mediaInspection, mediaVersion } from "./metadata";
import { computeModelIdentity, normalizeBaseModel } from "./models";
import { videoCapabilities } from "./video";

// Bump when changes to normalization affect persisted search fields or facets.
const parserVersion = 10;
const batchSize = 24;
const concurrentReaders = 4;

type Bindings = Record<string, string | number | null>;
type PendingMedia = { path: string; name: string; kind: MediaItem["kind"]; file_version: string };
type IndexedMedia = PendingMedia & {
  width?: number;
  height?: number;
  generation: GenerationDetails | null;
  failed: boolean;
};

function facetValues(generation: GenerationDetails) {
  const rows: [FacetKind, string][] = [];
  function add(kind: FacetKind, value: string | undefined) {
    const name = value?.trim();
    if (name && name.length <= 512) rows.push([kind, name]);
  }

  for (const model of generation.models) {
    if (model.kind === "LoRA") add("lora", model.name);
    else if (
      model.kind === "Checkpoint" ||
      model.kind === "Diffusion model" ||
      model.kind === "Model"
    ) {
      add("model", model.name);
    }
  }
  for (const pass of generation.passes) {
    add("sampler", pass.settings.find((setting) => setting.label === "Sampler")?.value);
  }
  add("source", generation.source);
  if (generation.workflow) add("workflow", generation.workflow.title ?? "Unnamed workflow");
  return rows;
}

export const activeLibrary = "(SELECT id FROM libraries JOIN library_root USING(root))";
export const ratingValue = `(SELECT stars FROM ratings r WHERE r.library_id=${activeLibrary} AND r.path=media.path AND r.version=media.file_version)`;
export const membershipValue = `(SELECT json_group_array(m.group_id) FROM memberships m JOIN groups g ON g.id=m.group_id
       WHERE m.path=media.path AND m.version=media.file_version AND g.library_id=${activeLibrary})`;
export const favoriteMatch = `EXISTS (
 SELECT 1 FROM favorites f
 WHERE f.library_id=(SELECT id FROM libraries JOIN library_root USING(root))
 AND f.path=media.path AND f.version=media.file_version
)`;

export function mediaPredicate(
  folder: string,
  descendants: boolean,
  filters: MediaFilters,
  except?: FacetKind,
) {
  const conditions: string[] = [];
  const values: Bindings = {};
  if (!descendants) {
    conditions.push("media.folder = $folder");
    values.folder = folder;
  } else if (folder) {
    conditions.push("(media.folder = $folder OR (media.folder >= $first AND media.folder < $end))");
    // The half-open range covers exactly the paths beginning with "folder/".
    values.folder = folder;
    values.first = folder + "/";
    values.end = folder + "0";
  }

  const buckets = new Map<string, string[]>();
  for (const key of filters.bucket ?? []) {
    const match = bucketPredicate(key);
    if (!match) conditions.push("0");
    else buckets.set(match.query, [...(buckets.get(match.query) ?? []), match.label]);
  }
  for (const [index, [query, labels]] of [...buckets].entries()) {
    const key = "bucket" + index;
    conditions.push(
      `media.path IN (SELECT path FROM (${query}) WHERE label IN (SELECT value FROM json_each($${key})))`,
    );
    values[key] = JSON.stringify(labels);
  }
  if (filters.favorite) conditions.push(favoriteMatch);
  for (const key of ["tag", "collection"] as const) {
    if (!filters[key]?.length) continue;
    conditions.push(`EXISTS(SELECT 1 FROM memberships m JOIN groups g ON g.id=m.group_id
     WHERE g.library_id=${activeLibrary} AND g.kind='${key}' AND g.id IN(SELECT value FROM json_each($${key}))
     AND m.path=media.path AND m.version=media.file_version)`);
    values[key] = JSON.stringify(filters[key]);
  }
  if (filters.rating?.length) {
    conditions.push(
      `coalesce(${ratingValue},0) IN(SELECT CAST(value AS INTEGER) FROM json_each($rating))`,
    );
    values.rating = JSON.stringify(filters.rating);
  }
  if (filters.kind) {
    conditions.push("media.kind = $mediaKind");
    values.mediaKind = filters.kind;
  }

  if (filters.prompt) {
    const terms = filters.prompt
      .normalize("NFC")
      .match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu)
      ?.slice(0, 24);
    if (terms?.length) {
      conditions.push(`media.path IN (
        SELECT gm.path FROM generation_search
        JOIN generation_metadata gm ON gm.id = generation_search.rowid
        WHERE generation_search MATCH $prompt
      )`);
      values.prompt = terms.map((term) => `"${term}"*`).join(" AND ");
    } else conditions.push("0");
  }

  if (filters.identity) {
    conditions.push(
      "media.path IN(SELECT media_path FROM indexed_models WHERE identity=$identityFilter)",
    );
    values.identityFilter = filters.identity;
  }
  const tests = new Map<string, string[]>();
  for (const [i, r] of (filters.rules ?? []).entries()) {
    const key = "rule" + i,
      field = r.field;
    const op = ["=", "<", ">", "<=", ">="].find((v) => v === r.op) ?? "=";
    let sql = "";
    let v: string | number = r.value;
    if (field === "filename") sql = `instr(lower(media.name),lower($${key}))>0`;
    if (field === "orientation") {
      const sign = r.value === "portrait" ? "<" : r.value === "landscape" ? ">" : "=";
      sql = `media.path IN(SELECT path FROM image_sizes WHERE width${sign}height)`;
    }
    if (field === "rating") {
      sql = `coalesce(${ratingValue},0)${op}$${key}`;
      v = Number(v);
    }
    if (field === "after" || field === "before") {
      sql = `media.modified${field === "after" ? ">=" : "<"}$${key}`;
      v = Date.parse(r.value);
    }
    if (field === "width" || field === "height") {
      sql = `media.path IN(SELECT path FROM image_sizes WHERE ${field}${op}$${key})`;
      v = Number(v);
    }
    if (field === "steps" || field === "seed") {
      sql = `${field}${op}$${key}`;
      if (field === "steps") v = Number(v);
    }
    if (!sql) continue;
    if (field !== "orientation") values[key] = v;
    tests.set(field, [...(tests.get(field) ?? []), sql]);
  }
  const pass: string[] = [];
  for (const [field, list] of tests)
    (field === "steps" || field === "seed" ? pass : conditions).push("(" + list.join(" OR ") + ")");
  if (pass.length)
    conditions.push(`media.path IN(SELECT path FROM indexed_passes WHERE ${pass.join(" AND ")})`);

  for (const kind of facetKinds) {
    const selected = filters.facets[kind];
    if (!selected?.length || except === kind) continue;
    conditions.push(`media.path IN (
      SELECT link.media_path FROM generation_values value
      JOIN generation_media_values link ON link.value_id = value.id
      WHERE value.kind = '${kind}' AND value.name COLLATE NOCASE IN (SELECT value FROM json_each($${kind}))
    )`);
    values[kind] = JSON.stringify(selected);
  }

  return { sql: conditions.join(" AND ") || "1", values };
}

export function openGenerationIndex(db: Database, scanning: () => Promise<void> | undefined) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS generation_metadata (
      id INTEGER PRIMARY KEY,
      path TEXT NOT NULL UNIQUE REFERENCES media(path) ON DELETE CASCADE,
      file_version TEXT NOT NULL,
      parser_version INTEGER NOT NULL,
      failed INTEGER NOT NULL,
      source TEXT,
      positive TEXT NOT NULL,
      negative TEXT NOT NULL,
      text_inputs TEXT NOT NULL,
      workflow TEXT,
      settings TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS indexed_models(media_path TEXT REFERENCES generation_metadata(path) ON DELETE CASCADE,identity TEXT,model_kind TEXT,name TEXT,version TEXT,hash TEXT,url TEXT,album INTEGER,triggers TEXT,PRIMARY KEY(media_path,identity)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS by_model ON indexed_models(identity,media_path);
    CREATE TABLE IF NOT EXISTS image_sizes(path TEXT PRIMARY KEY REFERENCES generation_metadata(path) ON DELETE CASCADE,width INTEGER,height INTEGER);
    CREATE TABLE IF NOT EXISTS indexed_passes(path TEXT REFERENCES generation_metadata(path) ON DELETE CASCADE,idx INTEGER,seed TEXT,steps INTEGER,PRIMARY KEY(path,idx)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS pass_seed ON indexed_passes(seed,steps);
    CREATE INDEX IF NOT EXISTS generation_failures ON generation_metadata(failed) WHERE failed = 1;
    CREATE TABLE IF NOT EXISTS generation_values (
      id INTEGER PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, UNIQUE(kind, name)
    );
    CREATE TABLE IF NOT EXISTS generation_media_values (
      media_path TEXT NOT NULL REFERENCES generation_metadata(path) ON DELETE CASCADE,
      value_id INTEGER NOT NULL REFERENCES generation_values(id) ON DELETE CASCADE,
      PRIMARY KEY(media_path, value_id)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS generation_by_value ON generation_media_values(value_id, media_path);

    CREATE VIRTUAL TABLE IF NOT EXISTS generation_search USING fts5(
      positive, negative, text_inputs, content='generation_metadata',
      content_rowid='id', tokenize='unicode61 remove_diacritics 2'
    );
    CREATE TRIGGER IF NOT EXISTS generation_search_insert AFTER INSERT ON generation_metadata BEGIN
      INSERT INTO generation_search(rowid, positive, negative, text_inputs)
      VALUES (new.id, new.positive, new.negative, new.text_inputs);
    END;
    CREATE TRIGGER IF NOT EXISTS generation_search_delete AFTER DELETE ON generation_metadata BEGIN
      INSERT INTO generation_search(generation_search, rowid, positive, negative, text_inputs)
      VALUES ('delete', old.id, old.positive, old.negative, old.text_inputs);
    END;
    CREATE TRIGGER IF NOT EXISTS generation_invalidate AFTER UPDATE OF file_version ON media
    WHEN new.file_version <> old.file_version BEGIN
      DELETE FROM generation_metadata WHERE path = new.path;
    END;
  `);
  const indexedModelCols = new Set(
    db
      .query<{ name: string }, []>("PRAGMA table_info(indexed_models)")
      .all()
      .map((col) => col.name),
  );
  if (!indexedModelCols.has("link_name")) {
    db.exec("ALTER TABLE indexed_models ADD COLUMN link_name TEXT");
  }
  if (!indexedModelCols.has("base_model")) {
    db.exec("ALTER TABLE indexed_models ADD COLUMN base_model TEXT");
  }
  db.query("DELETE FROM generation_metadata WHERE parser_version <> ?").run(parserVersion);

  const indexedKinds = videoCapabilities.probe ? "1" : "m.kind = 'image'";
  const pending = db.query<PendingMedia, [string, number]>(`
    SELECT m.path, m.name, m.kind, m.file_version FROM media m
    LEFT JOIN generation_metadata gm ON gm.path = m.path
    WHERE m.path > ? AND ${indexedKinds} AND gm.id IS NULL
    ORDER BY m.path LIMIT ?
  `);
  const getRoot = db.query<{ root: string }, []>("SELECT root FROM library_root");
  const version = db.query<{ file_version: string }, [string]>(
    "SELECT file_version FROM media WHERE path = ?",
  );
  const put = db.query(`
    INSERT OR IGNORE INTO generation_metadata
      (path, file_version, parser_version, failed, source, positive, negative, text_inputs, workflow, settings)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const putValue = db.query("INSERT OR IGNORE INTO generation_values(kind, name) VALUES (?, ?)");
  const linkValue = db.query(`
    INSERT OR IGNORE INTO generation_media_values(media_path, value_id)
    SELECT ?, id FROM generation_values WHERE kind = ? AND name = ?
  `);
  let counts: Omit<GenerationIndexStatus, "running"> | undefined;
  const saveBatch = db.transaction((root: string, rows: IndexedMedia[]) => {
    if (getRoot.get()?.root !== root) return;
    const added = { indexed: 0, withMetadata: 0, failed: 0 };
    for (const row of rows) {
      if (version.get(row.path)?.file_version !== row.file_version) continue;
      const generation = row.generation;
      prefetchCivitaiModels(generation?.models ?? []);
      const result = put.run(
        row.path,
        row.file_version,
        parserVersion,
        Number(row.failed),
        generation?.source ?? null,
        generation?.positive.join("\n") ?? "",
        generation?.negative.join("\n") ?? "",
        generation?.textInputs.join("\n") ?? "",
        generation?.workflow?.title ?? null,
        JSON.stringify({
          width: row.width,
          height: row.height,
          model: generation?.models.find((m) =>
            ["Checkpoint", "Diffusion model", "Model"].includes(m.kind),
          )?.name,
          passes: generation?.passes ?? [],
          extra: generation?.extraSettings ?? [],
        }),
      );
      if (!result.changes) continue;
      added.indexed++;
      if (generation?.source != null) added.withMetadata++;
      if (row.failed) added.failed++;
      if (row.width && row.height)
        db.query("INSERT INTO image_sizes VALUES(?,?,?)").run(row.path, row.width, row.height);
      if (!generation) continue;
      for (const model of generation.models) {
        if (["Text encoder", "VAE", "Detector"].includes(model.kind)) continue;
        const url = model.url?.startsWith("https://") ? model.url : null;
        const identity = computeModelIdentity(
          model.kind,
          model.name,
          model.version,
          model.hash,
          url,
        );
        const baseModel = normalizeBaseModel(model.baseModel, model.name) ?? null;
        db.query("INSERT OR IGNORE INTO indexed_models VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(
          row.path,
          identity,
          model.kind,
          model.name,
          model.version ?? null,
          model.hash ?? null,
          url,
          Number(!!model.album),
          JSON.stringify(model.triggers ?? []),
          model.linkName ?? null,
          baseModel,
        );
      }
      if (!generation.multipleOutputs)
        for (const [index, p] of generation.passes.entries()) {
          const seed = p.settings.find((s) => s.label === "Seed")?.value;
          const steps = p.settings.find((s) => s.label === "Steps")?.value;
          db.query("INSERT INTO indexed_passes VALUES(?,?,?,?)").run(
            row.path,
            index,
            seed ?? null,
            steps && /^\d+$/.test(steps) ? Number(steps) : null,
          );
        }
      for (const [kind, value] of facetValues(generation)) {
        putValue.run(kind, value);
        linkValue.run(row.path, kind, value);
      }
    }
    return added;
  });

  async function inspect(root: string, row: PendingMedia): Promise<IndexedMedia | null> {
    const expected = join(root, row.path);
    const current = await realpath(expected).catch(() => null);
    if (current !== expected) return null;
    const before = await stat(current).catch(() => null);
    if (!before?.isFile() || mediaVersion(before) !== row.file_version) return null;
    const inspection = await mediaInspection(current, row.name, row.kind, row.file_version).catch(
      () => null,
    );
    const after = await stat(current).catch(() => null);
    if (!after?.isFile() || mediaVersion(after) !== row.file_version) return null;
    return {
      ...row,
      width: inspection?.details.width,
      height: inspection?.details.height,
      generation: inspection?.details.generation ?? null,
      failed: !inspection,
    };
  }

  let scheduledRoot: string | undefined;
  let worker: Promise<void> | undefined;

  async function drain() {
    while (scheduledRoot) {
      const root = scheduledRoot;
      scheduledRoot = undefined;
      let after = "";
      while (!scheduledRoot) {
        const rows = pending.all(after, batchSize);
        if (!rows.length) break;
        after = rows[rows.length - 1]!.path;
        const results: IndexedMedia[] = [];
        for (let i = 0; i < rows.length; i += concurrentReaders) {
          const group = await Promise.all(
            rows.slice(i, i + concurrentReaders).map((row) => inspect(root, row)),
          );
          for (const result of group) if (result) results.push(result);
        }
        // Never block the HTTP thread on a worker holding SQLite's writer lock.
        await scanning()?.catch(() => {});
        const added = saveBatch.immediate(root, results);
        if (counts && added) {
          counts.indexed += added.indexed;
          counts.withMetadata += added.withMetadata;
          counts.failed += added.failed;
        }
      }
    }
    await scanning()?.catch(() => {});
    db.exec(`DELETE FROM generation_values WHERE NOT EXISTS (
      SELECT 1 FROM generation_media_values WHERE value_id = generation_values.id
    )`);
  }

  function schedule(root: string, changed = true, retryFailed = false) {
    const retried =
      retryFailed && db.query("DELETE FROM generation_metadata WHERE failed = 1").run().changes > 0;
    // A no-op scan should neither restart an active backfill nor walk a
    // complete metadata index again. Incomplete idle scans still retry.
    if (!changed && !retried && (worker || (counts && counts.indexed === counts.total))) return;
    // Refresh can remove or invalidate rows. Recount once per snapshot,
    // then advance only by successfully committed inserts.
    counts = undefined;
    scheduledRoot = root;
    worker ??= drain()
      .catch(console.error)
      .finally(() => {
        worker = undefined;
        if (scheduledRoot) schedule(scheduledRoot);
      });
  }

  const progress = db.query<Omit<GenerationIndexStatus, "running">, []>(`
    SELECT (SELECT count(*) FROM media m WHERE ${indexedKinds}) AS total,
      count(*) AS indexed, count(source) AS withMetadata, coalesce(sum(failed), 0) AS failed
    FROM generation_metadata gm JOIN media m ON m.path = gm.path
    WHERE ${indexedKinds}
  `);
  function status(): GenerationIndexStatus {
    counts ??= progress.get()!;
    return { ...counts, running: Boolean(worker) };
  }

  function options(folder: string, kind: FacetKind, search: string, filters: MediaFilters) {
    const predicate = mediaPredicate(folder, true, filters, kind);
    return db
      .query<FacetOption, Bindings>(`
      SELECT v.name, count(*) AS count
      FROM generation_values v JOIN generation_media_values l ON l.value_id = v.id
      JOIN media ON media.path = l.media_path
      WHERE v.kind = $kind AND instr(lower(v.name), lower($search)) > 0 AND ${predicate.sql}
      GROUP BY v.id ORDER BY count DESC, v.name COLLATE NOCASE LIMIT 80
    `)
      .all({ ...predicate.values, kind, search });
  }

  return {
    schedule,
    status,
    options,
  };
}
