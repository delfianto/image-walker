import type { Database } from "bun:sqlite";
import { readGalleryLocation } from "../shared/gallery-route";
import { mediaPredicate } from "./generation-index";
export function scope(input: Record<string, unknown>) {
  const { folder, filters } = readGalleryLocation(
    new URL(typeof input.href === "string" ? input.href : "/", "http://localhost"),
  );
  return mediaPredicate(folder, true, filters);
}
export function models(db: Database, input: Record<string, unknown>) {
  const { sql, values } = scope(input);
  const base = `FROM media JOIN indexed_models im ON im.media_path=media.path WHERE ${sql}`;
  if (typeof input.identity === "string") {
    return db
      .query(`SELECT v.kind,v.name,count(DISTINCT media.path) amount
 FROM media JOIN indexed_models im ON im.media_path=media.path
 JOIN generation_media_values mv ON mv.media_path=media.path
 JOIN generation_values v ON v.id=mv.value_id
 WHERE ${sql} AND im.identity=$identity AND v.kind IN ('lora','sampler') AND v.name<>im.name
 GROUP BY v.kind,v.name ORDER BY amount DESC,v.name LIMIT 20`)
      .all({ ...values, identity: input.identity });
  }
  const offset = Number.isInteger(input.offset) ? Number(input.offset) : 0;
  return db
    .query(`WITH matches AS (
 SELECT im.*,media.modified,media.path,media.bytes,media.name AS filename,media.kind AS mediaKind,
 row_number() OVER(PARTITION BY im.identity ORDER BY media.modified DESC,media.path) AS position,
 count(*) OVER(PARTITION BY im.identity) AS amount,sum(im.album) OVER(PARTITION BY im.identity) AS inferred
 ${base}
 ) SELECT * FROM matches WHERE position=1 AND ($kind='' OR model_kind=$kind)
 AND instr(lower(name||' '||coalesce(version,'')),lower($search))>0 ORDER BY amount DESC,identity LIMIT 25 OFFSET $offset`)
    .all({
      ...values,
      kind: String(input.kind ?? ""),
      search: String(input.search ?? "").slice(0, 240),
      offset,
    });
}
