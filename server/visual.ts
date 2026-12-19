import type { Database } from "bun:sqlite";
import { stat } from "node:fs/promises";
import sharp from "sharp";
import type { GalleryItem } from "../shared/library";
import { mediaVersion } from "./metadata";
import { invalid } from "./workspace";
import { scope } from "./explore";

export async function fingerprint(file: string) {
  const pixels = await sharp(file)
    .rotate()
    .resize(9, 8, { fit: "fill" })
    .removeAlpha()
    .greyscale()
    .raw()
    .toBuffer();
  let bits = "";
  for (let i = 0; i < 72; i++) if (i % 9 !== 8) bits += Number(pixels[i] > pixels[i + 1]);
  return bits;
}
async function digest(file: string, signal: AbortSignal) {
  const hash = new Bun.CryptoHasher("sha256");
  for await (const chunk of Bun.file(file).stream()) {
    signal.throwIfAborted();
    hash.update(chunk);
  }
  return hash.digest("hex");
}
type FileRow = {
  path: string;
  version: string;
  kind: string;
  candidate: number;
  exact: string | null;
  visual: string | null;
  bytes: number;
};
type Inspect = (row: FileRow, file: string, signal: AbortSignal) => Promise<() => void>;
export function visualJobs(
  db: Database,
  original: (path: string) => Promise<{ file: string }>,
  resolve: (path: string, version: string) => GalleryItem | null,
) {
  db.exec(`CREATE TABLE IF NOT EXISTS fingerprints(library_id TEXT,path TEXT,version TEXT,exact TEXT,visual TEXT,PRIMARY KEY(library_id,path)) WITHOUT ROWID;
 CREATE TABLE IF NOT EXISTS dismissed(library_id TEXT,pair TEXT,PRIMARY KEY(library_id,pair)) WITHOUT ROWID;
 CREATE INDEX IF NOT EXISTS fingerprints_path ON fingerprints(path);
 CREATE TRIGGER IF NOT EXISTS fingerprints_changed AFTER UPDATE OF file_version ON media WHEN old.file_version<>new.file_version BEGIN DELETE FROM fingerprints WHERE path=old.path AND version=old.file_version; END;
 CREATE TRIGGER IF NOT EXISTS fingerprints_removed AFTER DELETE ON media BEGIN DELETE FROM fingerprints WHERE path=old.path AND version=old.file_version; END;
 CREATE INDEX IF NOT EXISTS media_sizes ON media(bytes);`);
  const progress = { running: false, total: 0, done: 0, failed: 0, paused: false };
  let controller: AbortController | undefined;
  async function scan(rows: FileRow[], inspect: Inspect) {
    if (progress.running) return;
    controller = new AbortController();
    const signal = controller.signal;
    Object.assign(progress, {
      running: true,
      total: rows.length,
      done: 0,
      failed: 0,
      paused: false,
    });
    try {
      for (const row of rows) {
        if (signal.aborted) break;
        try {
          const { file } = await original(row.path);
          if (mediaVersion(await stat(file)) !== row.version) throw new Error();
          const commit = await inspect(row, file, signal);
          if (signal.aborted) break;
          if (mediaVersion(await stat(file)) !== row.version) throw new Error();
          commit();
        } catch {
          if (signal.aborted) break;
          progress.failed++;
        }
        progress.done++;
        if (progress.done % 12 === 0) await Bun.sleep(5);
      }
    } finally {
      progress.running = false;
      progress.paused = signal.aborted;
    }
  }
  function duplicates(id: string, input: Record<string, unknown>) {
    const { sql, values } = scope(input);
    if (input.command === "pause") controller?.abort();
    if (input.command === "dismiss") {
      if (typeof input.pair !== "string" || !/^[a-f0-9]{64}$/.test(input.pair)) invalid();
      db.query("INSERT OR IGNORE INTO dismissed VALUES(?,?)").run(id, input.pair);
    }
    if (input.command === "start" && !progress.running) {
      const rows = db
        .query<
          FileRow,
          [string]
        >(`SELECT media.path,media.kind,media.file_version AS version,exact,visual,
    EXISTS(SELECT 1 FROM media other WHERE other.bytes=media.bytes AND other.path<>media.path) AS candidate
    FROM media LEFT JOIN fingerprints f ON f.library_id=? AND media.path=f.path AND f.version=media.file_version
    WHERE (media.kind='image' AND visual IS NULL) OR (candidate AND exact IS NULL) ORDER BY media.path`)
        .all(id);
      void scan(rows, async (row, file, signal) => {
        const exact = row.exact ?? (row.candidate ? await digest(file, signal) : null);
        const visual =
          row.visual ?? (row.kind === "image" ? await fingerprint(file).catch(() => null) : null);
        return () => {
          db.query("INSERT OR REPLACE INTO fingerprints VALUES(?,?,?,?,?)").run(
            id,
            row.path,
            row.version,
            exact,
            visual,
          );
          if (!visual && row.kind === "image") throw new Error();
        };
      });
    }
    if (input.command === "status") return { progress };
    const rows = db
      .query<
        FileRow,
        Record<string, string | number | null>
      >(`SELECT media.path,media.file_version AS version,media.bytes,f.exact,f.visual FROM media
    JOIN fingerprints f ON media.path=f.path AND f.version=media.file_version AND f.library_id=$lib WHERE ${sql} ORDER BY media.path`)
      .all({ ...values, lib: id });
    const dismissed = new Set(
      db
        .query<{ pair: string }, [string]>("SELECT pair FROM dismissed WHERE library_id=?")
        .all(id)
        .map((r) => r.pair),
    );
    const groups = new Map<string, FileRow[]>();
    const buckets = new Map<string, FileRow[]>();
    const matches: { type: string; pair: string; count: number; items: GalleryItem[] }[] = [];
    const offset = Math.max(0, Number(input.offset) || 0);
    let total = 0;
    function push(type: string, a: FileRow, b: FileRow, count = 2) {
      const pair = Bun.SHA256.hash(
        JSON.stringify([type, a.path, a.version, b.path, b.version]),
        "hex",
      );
      if (dismissed.has(pair) || total++ < offset || matches.length >= 24) return;
      const items = [resolve(a.path, a.version), resolve(b.path, b.version)];
      if (items[0] && items[1]) matches.push({ type, pair, count, items: [items[0], items[1]] });
    }
    for (const row of rows) {
      if (row.exact) {
        const group = groups.get(row.exact) ?? [];
        group.push(row);
        groups.set(row.exact, group);
        if (group.length > 1) continue;
      }
      if (!row.visual) continue;
      const candidates = new Set<FileRow>();
      // Five bands guarantee a matching band for fingerprints up to four bits apart.
      for (let i = 0; i < 5; i++) {
        const band = i + ":" + row.visual.slice(i * 13, i * 13 + 13);
        const list = buckets.get(band) ?? [];
        for (const v of list) candidates.add(v);
        if (list.length < 32) list.push(row);
        buckets.set(band, list);
      }
      for (const other of candidates) {
        let distance = 0;
        for (let i = 0; i < 64 && distance <= 4; i++)
          if (row.visual[i] !== other.visual![i]) distance++;
        if (distance <= 4) {
          push("Possible match", other, row);
          break;
        }
      }
    }
    for (const group of groups.values())
      for (let i = 1; i < group.length; i++) push("Exact copy", group[0], group[i], group.length);
    return { matches, total, progress, indexed: rows.length };
  }
  return duplicates;
}
