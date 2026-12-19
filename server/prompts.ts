import type { Database } from "bun:sqlite";
import { stat } from "node:fs/promises";
import { mediaInspection, mediaVersion } from "./metadata";
import { destination, transfer } from "./comfy";
import { invalid, text } from "./workspace";
import type { GalleryItem, MediaItem } from "../shared/library";
type Ref = { path: string; version: string };
export function promptStore(
  db: Database,
  checked: (item: unknown) => Ref,
  original: (path: string) => Promise<{ file: string; item: MediaItem }>,
  resolve: (path: string, version: string) => GalleryItem | null,
  waitForWriter: () => Promise<void> | undefined,
) {
  db.exec(`CREATE TABLE IF NOT EXISTS prompts(id TEXT PRIMARY KEY,library_id TEXT REFERENCES libraries(id),title TEXT,notes TEXT,tags TEXT,path TEXT,version TEXT,settings TEXT,workflow TEXT,created INTEGER,schema_version INTEGER);
 CREATE INDEX IF NOT EXISTS prompts_order ON prompts(library_id,created DESC)`);
  return async function prompts(id: string, input: Record<string, unknown>) {
    const action = input.action;
    if (action === "listPrompts") {
      const q = String(input.q ?? "").slice(0, 240),
        tag = String(input.tag ?? "").slice(0, 80);
      const limit = Number(input.limit) === 36 ? 37 : 21;
      const rows = db
        .query<
          {
            id: string;
            title: string;
            notes: string;
            tags: string;
            path: string;
            version: string;
            copied: number;
            created: number;
            settings: string;
          },
          [string, string, string, string, number, number]
        >(`SELECT id,title,notes,tags,path,version,workflow IS NOT NULL AS copied,created,settings FROM prompts
   WHERE library_id=? AND instr(lower(title||notes||tags||settings),lower(?))>0 AND (?='' OR ? IN (SELECT value FROM json_each(tags))) ORDER BY created DESC,id LIMIT ? OFFSET ?`)
        .all(id, q, tag, tag, limit, Number(input.offset) || 0);
      return rows.map(({ path, version, settings, ...row }) => {
        let promptPreview = "";
        let fullPrompt = "";
        let modelName: string | null = null;
        try {
          const parsed = JSON.parse(settings) as {
            positive?: string[];
            textInputs?: string[];
            models?: Array<{ kind?: string; name?: string; linkName?: string }>;
          };
          const lines = parsed.positive?.length ? parsed.positive : (parsed.textInputs ?? []);
          fullPrompt = lines.join("\n");
          promptPreview = fullPrompt.slice(0, 500);
          const primary =
            parsed.models?.find((m) =>
              ["Checkpoint", "Diffusion model", "Model"].includes(m.kind ?? ""),
            ) ?? parsed.models?.[0];
          modelName = primary?.linkName ?? primary?.name ?? null;
        } catch {
          // Keep empty summary if legacy JSON is unreadable.
        }
        return {
          ...row,
          promptPreview,
          fullPrompt,
          modelName,
          item: resolve(path, version),
        };
      });
    }
    if (action === "readPrompt") {
      const row = db
        .query<{ settings: string; workflow: string | null }, [string, string]>(
          "SELECT settings,workflow FROM prompts WHERE library_id=? AND id=? AND schema_version=1",
        )
        .get(id, text(input.key));
      if (!row) invalid("Saved prompt unavailable.");
      return { settings: JSON.parse(row.settings), workflow: row.workflow };
    }
    if (action === "deletePrompt") {
      db.query("DELETE FROM prompts WHERE library_id=? AND id=?").run(id, text(input.key));
      return {};
    }
    if (action === "transfer") {
      const target = destination();
      if (!target || target !== input.destination)
        invalid("ComfyUI destination changed. Reopen the preview.");
      const { path, version } = checked(input.item);
      const { file, item } = await original(path);
      const inspection = await mediaInspection(file, item.name, item.kind);
      if (
        !inspection.details.generation?.workflow ||
        !inspection.embedded.workflow ||
        mediaVersion(await stat(file)) !== version
      )
        invalid("Workflow unavailable. Refresh the library.");
      return transfer(inspection.embedded.workflow, target);
    }
    const title = text(input.title, 160);
    const notes = String(input.notes ?? "");
    if (notes.length > 8000) invalid("Shorten notes to 8000 characters.");
    const tags = JSON.stringify(
      [
        ...new Set(
          String(input.tags ?? "")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
            .map((s) => text(s)),
        ),
      ].slice(0, 30),
    );
    if (action === "editPrompt") {
      db.query("UPDATE prompts SET title=?,notes=?,tags=? WHERE library_id=? AND id=?").run(
        title,
        notes,
        tags,
        id,
        text(input.key),
      );
      return {};
    }
    if (action !== "savePrompt") invalid();
    const { path, version } = checked(input.item);
    const { file, item } = await original(path);
    const inspection = await mediaInspection(file, item.name, item.kind);
    const generation = inspection.details.generation;
    if (!generation || mediaVersion(await stat(file)) !== version)
      invalid("Source changed. Refresh and try again.");
    function selected<T>(values: T[], key: string) {
      const index = input[key];
      if (index === -1) return values;
      if (typeof index !== "number" || !Number.isInteger(index) || values[index] === undefined)
        invalid();
      return [values[index]];
    }
    const settings = JSON.stringify({
      ...generation,
      positive: selected(generation.positive, "positive"),
      negative: selected(generation.negative, "negative"),
      textInputs: selected(generation.textInputs, "textInputs"),
      passes: selected(generation.passes, "pass"),
    });
    const workflow = input.copy && generation.workflow ? inspection.embedded.workflow : null;
    if (input.copy && !workflow) invalid("This source has no editable workflow.");
    if (Buffer.byteLength(settings) + Buffer.byteLength(workflow ?? "") > 5 * 1024 * 1024)
      invalid("Snapshot exceeds 5 MiB. Try saving without a workflow.");
    await waitForWriter();
    checked(input.item);
    db.query("INSERT INTO prompts VALUES(?,?,?,?,?,?,?,?,?,?,1)").run(
      crypto.randomUUID(),
      id,
      title,
      notes,
      tags,
      path,
      version,
      settings,
      workflow ?? null,
      Date.now(),
    );
    return {};
  };
}
