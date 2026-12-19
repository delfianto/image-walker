import type { Database } from "bun:sqlite";
import { stat } from "node:fs/promises";
import { mediaVersion } from "./metadata";
import type { GalleryItem } from "../shared/library";
import { scope } from "./explore";

const model = "1eeff551a67ae8d565ca33b572fc4b66e3ef357b0eb2863bb9ff47a918cc4088";
const encoder = model + "-224-rgb-center-v1";
type Row = { path: string; version: string };
export function similarityStore(
  db: Database,
  original: (path: string) => Promise<{ file: string }>,
  resolve: (path: string, version: string) => GalleryItem | null,
  checked: (item: unknown) => Row,
  waitForWriter: () => Promise<void> | undefined,
) {
  db.exec(`CREATE TABLE IF NOT EXISTS vectors(library_id TEXT,path TEXT,version TEXT,encoder TEXT,vector BLOB,PRIMARY KEY(library_id,path)) WITHOUT ROWID;
 CREATE INDEX IF NOT EXISTS vectors_path ON vectors(path);
 CREATE TRIGGER IF NOT EXISTS vector_invalidate AFTER UPDATE OF file_version ON media WHEN old.file_version<>new.file_version BEGIN DELETE FROM vectors WHERE path=old.path AND version=old.file_version; END;
 CREATE TRIGGER IF NOT EXISTS vector_remove AFTER DELETE ON media BEGIN DELETE FROM vectors WHERE path=old.path AND version=old.file_version; END;`);
  const state = { running: false, failed: 0, message: "" };
  let controller: AbortController | undefined;
  async function scan(id: string) {
    if (state.running) return;
    state.running = true;
    state.failed = 0;
    state.message = "";
    controller = new AbortController();
    const { signal } = controller;
    let worker: Worker | undefined;
    try {
      const path = process.env.IMAGE_WALKER_SQUEEZENET;
      if (
        !path ||
        Bun.file(path).size !== 4956208 ||
        Bun.SHA256.hash(await Bun.file(path).bytes(), "hex") !== model
      )
        throw new Error("Configure the supported SqueezeNet 1.1 file and retry.");
      worker = new Worker(new URL("./encoder.ts", import.meta.url).href);
      const engine = worker;
      await new Promise<void>((accept, reject) => {
        const timer = setTimeout(() => reject(new Error("Encoder startup timed out.")), 10000);
        engine.onmessage = () => {
          clearTimeout(timer);
          accept();
        };
        engine.onerror = () => {
          clearTimeout(timer);
          reject(new Error("Encoder failed to start."));
        };
      });
      const pending = db.query<Row, [string, string, string]>(
        `SELECT path,file_version AS version FROM media WHERE kind='image' AND path>? AND NOT EXISTS(SELECT 1 FROM vectors v WHERE v.path=media.path AND v.library_id=? AND v.version=media.file_version AND v.encoder=?) ORDER BY path LIMIT 32`,
      );
      const save = db.query(
        "INSERT OR REPLACE INTO vectors SELECT ?,path,file_version,?,? FROM media WHERE path=? AND file_version=?",
      );
      let cursor = "";
      while (!signal.aborted) {
        const batch = pending.all(cursor, id, encoder);
        if (!batch.length) break;
        for (const row of batch) {
          cursor = row.path;
          if (signal.aborted) return;
          const file = (await original(row.path).catch(() => null))?.file;
          if (
            !file ||
            (await stat(file)
              .then((s) => mediaVersion(s) !== row.version)
              .catch(() => true))
          ) {
            state.failed++;
            continue;
          }
          const result = await new Promise<Float32Array | null>((accept, reject) => {
            const timeout = setTimeout(
              () => reject(new Error("Encoder timed out. Retry indexing.")),
              30000,
            );
            engine.onmessage = (e) => {
              clearTimeout(timeout);
              accept(e.data);
            };
            engine.onerror = () => {
              clearTimeout(timeout);
              reject(new Error("Encoder failed. Check the local model."));
            };
            engine.postMessage(file);
          });
          if (signal.aborted) return;
          if (
            !result ||
            (await stat(file)
              .then((s) => mediaVersion(s) !== row.version)
              .catch(() => true))
          ) {
            state.failed++;
            continue;
          }
          await waitForWriter();
          if (signal.aborted) return;
          save.run(id, encoder, new Uint8Array(result.buffer), row.path, row.version);
        }
      }
    } catch (e) {
      state.message = (e as Error).message;
    } finally {
      worker?.terminate();
      state.running = false;
    }
  }
  return async function similarity(id: string, input: Record<string, unknown>) {
    if (input.command === "start") void scan(id);
    if (input.command === "pause" || input.command === "clear") controller?.abort();
    if (input.command === "clear") db.query("DELETE FROM vectors WHERE library_id=?").run(id);
    const { sql, values } = scope(input);
    const totals = db
      .query<{ total: number; indexed: number }, [string, string]>(
        `SELECT count(*) total,count(v.vector) AS indexed FROM media LEFT JOIN vectors v ON v.path=media.path AND v.library_id=? AND v.encoder=? AND v.version=media.file_version WHERE media.kind='image'`,
      )
      .get(id, encoder)!;
    const matches: { item: GalleryItem; score: number }[] = [];
    const configured = !!process.env.IMAGE_WALKER_SQUEEZENET;
    if (input.item && !state.running && configured) {
      const item = checked(input.item);
      const row = db
        .query<{ vector: Uint8Array }, [string, string, string, string]>(
          "SELECT vector FROM vectors WHERE library_id=? AND path=? AND version=? AND encoder=?",
        )
        .get(id, item.path, item.version, encoder);
      if (row) {
        const query = new Float32Array(Uint8Array.from(row.vector).buffer);
        const candidates = db.query<
          Row & { vector: Uint8Array },
          Record<string, string | number | null>
        >(`SELECT v.path,v.version,v.vector FROM media JOIN vectors v ON v.path=media.path AND v.version=media.file_version
     WHERE v.library_id=$lib AND v.encoder=$encoder AND v.path<>$source AND v.path>$cursor AND ${sql} ORDER BY v.path LIMIT 128`);
        let cursor = "";
        for (;;) {
          const rows = candidates.all({ ...values, lib: id, encoder, source: item.path, cursor });
          if (!rows.length) break;
          for (const v of rows) {
            cursor = v.path;
            const data = new Float32Array(Uint8Array.from(v.vector).buffer);
            let score = 0;
            for (let i = 0; i < data.length; i++) score += query[i] * data[i];
            if (matches.length >= 24 && score <= matches[23].score) continue;
            const other = resolve(v.path, v.version);
            if (other) {
              matches.push({ score, item: other });
              matches.sort((a, b) => b.score - a.score);
              matches.length = Math.min(24, matches.length);
            }
          }
          await Bun.sleep(1);
        }
      }
    }
    return { ...state, ...totals, configured, matches };
  };
}
