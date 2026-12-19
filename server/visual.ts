import type { Database } from "bun:sqlite";
import { stat } from "node:fs/promises";
import sharp from "sharp";
import type { GalleryItem } from "../shared/library";
import { mediaVersion } from "./metadata";
import { invalid } from "./workspace";
import { background } from "./background";
import { limitConcurrency } from "../shared/concurrency";
import type { DuplicatePage } from "./duplicate-matches";
import { scope } from "./explore";

const runReview = limitConcurrency(2);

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
};
type Inspect = (row: FileRow, file: string, signal: AbortSignal) => Promise<() => void>;
export function visualJobs(
  db: Database,
  original: (path: string) => Promise<{ file: string }>,
  resolve: (path: string, version: string) => GalleryItem | null,
  waitForWriter: () => Promise<void> | undefined,
) {
  db.run(`CREATE TABLE IF NOT EXISTS fingerprints(library_id TEXT,path TEXT,version TEXT,exact TEXT,visual TEXT,PRIMARY KEY(library_id,path)) WITHOUT ROWID;
 CREATE TABLE IF NOT EXISTS dismissed(library_id TEXT,pair TEXT,PRIMARY KEY(library_id,pair)) WITHOUT ROWID;
 CREATE INDEX IF NOT EXISTS fingerprints_path ON fingerprints(path);
 CREATE TRIGGER IF NOT EXISTS fingerprints_changed AFTER UPDATE OF file_version ON media WHEN old.file_version<>new.file_version BEGIN DELETE FROM fingerprints WHERE path=old.path AND version=old.file_version; END;
 CREATE TRIGGER IF NOT EXISTS fingerprints_removed AFTER DELETE ON media BEGIN DELETE FROM fingerprints WHERE path=old.path AND version=old.file_version; END;
 CREATE INDEX IF NOT EXISTS media_sizes ON media(bytes);`);
  const progress = { running: false, total: 0, done: 0, failed: 0, paused: false };
  let controller: AbortController | undefined;
  const batch = db.query<
    FileRow,
    [string, string]
  >(`SELECT media.path,media.kind,media.file_version AS version,exact,visual,
    EXISTS(SELECT 1 FROM media other WHERE other.bytes=media.bytes AND other.path<>media.path) AS candidate
    FROM media LEFT JOIN fingerprints f ON f.library_id=? AND media.path=f.path AND f.version=media.file_version
    WHERE media.path>? ORDER BY media.path LIMIT 128`);
  async function scan(id: string, inspect: Inspect) {
    if (progress.running) return;
    controller = new AbortController();
    const signal = controller.signal;
    Object.assign(progress, {
      running: true,
      total: db.query<{ n: number }, []>("SELECT count(*) n FROM media").get()!.n,
      done: 0,
      failed: 0,
      paused: false,
    });
    try {
      let cursor = "";
      while (!signal.aborted) {
        const rows = batch.all(id, cursor);
        if (!rows.length) break;
        cursor = rows.at(-1)!.path;
        for (const row of rows) {
          if (signal.aborted) break;
          if ((row.kind !== "image" || row.visual) && (!row.candidate || row.exact)) {
            progress.done++;
            continue;
          }
          try {
            const { file } = await original(row.path);
            if (mediaVersion(await stat(file)) !== row.version) throw new Error();
            const commit = await inspect(row, file, signal);
            await waitForWriter();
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
        await Bun.sleep(1);
      }
    } finally {
      progress.running = false;
      progress.paused = signal.aborted;
    }
  }
  async function duplicates(id: string, input: Record<string, unknown>) {
    const { sql, values } = scope(input);
    if (input.command === "pause") controller?.abort();
    if (input.command === "dismiss") {
      if (typeof input.pair !== "string" || !/^[a-f0-9]{64}$/.test(input.pair)) invalid();
      db.query("INSERT OR IGNORE INTO dismissed VALUES(?,?)").run(id, input.pair);
    }
    if (input.command === "start" && !progress.running) {
      void scan(id, async (row, file, signal) => {
        const exact = row.exact ?? (row.candidate ? await digest(file, signal) : null);
        const visual =
          row.visual ?? (row.kind === "image" ? await fingerprint(file).catch(() => null) : null);
        return () => {
          db.query(`INSERT OR REPLACE INTO fingerprints
            SELECT ?,path,file_version,?,? FROM media WHERE path=? AND file_version=?`).run(
            id,
            exact,
            visual,
            row.path,
            row.version,
          );
          if (!visual && row.kind === "image") throw new Error();
        };
      }).catch(console.error);
    }
    if (input.command === "status") return { progress };
    const offset = Math.max(0, Math.trunc(Number(input.offset) || 0));
    const filter = typeof input.type === "string" ? input.type : "";
    const scanning = progress.running;
    const page = await runReview(() =>
      background<DuplicatePage>(new URL("./duplicate-worker.ts", import.meta.url), {
        database: db.filename,
        id,
        sql,
        values,
        offset,
        filter,
      }),
    );
    const matches = page.matches.flatMap((pair) => {
      const [a, b] = pair.items.map((item) => resolve(item.path, item.version));
      return a && b ? [{ ...pair, items: [a, b] }] : [];
    });
    return { ...page, matches, progress: { ...progress, running: scanning || progress.running } };
  }
  return duplicates;
}
