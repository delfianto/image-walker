import type { Database } from "bun:sqlite";

const dimensions = `CASE WHEN sz.width IS NULL THEN 'Unknown' WHEN max(sz.width,sz.height)<768 THEN 'Under 768 px' WHEN max(sz.width,sz.height)<1536 THEN '768–1535 px' ELSE '1536 px and up' END`;
const buckets = {
  "Longest side": `SELECT m.path,${dimensions} AS label FROM media m LEFT JOIN image_sizes sz ON sz.path=m.path`,
  "Modified month (UTC)": `SELECT path,strftime('%Y-%m',modified/1000,'unixepoch') label FROM media`,
  Sampler: `SELECT l.media_path path,v.name label FROM generation_media_values l JOIN generation_values v ON v.id=l.value_id WHERE v.kind='sampler'`,
  "Models and LoRAs": `SELECT media_path path,model_kind||' · '||name label FROM indexed_models WHERE album=0`,
};
export function bucketPredicate(key: string) {
  const entry = Object.entries(buckets).find(([name]) => key.startsWith(name + " · "));
  if (!entry) return null;
  return {
    query: entry[1],
    label: key.slice(entry[0].length + 3),
  };
}
export function analytics(
  db: Database,
  { sql, values }: { sql: string; values: Record<string, string | number | null> },
) {
  const prefix = `WITH scoped AS (SELECT media.path FROM media WHERE ${sql})`;
  const coverage = db
    .query<{ total: number; processed: number; recognized: number; failed: number }, typeof values>(
      `${prefix} SELECT count(*) total,count(g.path) processed,count(g.source) recognized,coalesce(sum(g.failed),0) failed FROM scoped s LEFT JOIN generation_metadata g ON s.path=g.path`,
    )
    .get(values)!;
  const sections = Object.entries(buckets).map(([name, query]) => {
    // Size and date assign one label per scoped file. Model versions
    // can share a display name, so count each path once per label.
    const single = name === "Longest side" || name === "Modified month (UTC)";
    const data = `${prefix}, matches AS (SELECT path,label FROM (${query}) JOIN scoped USING(path))`;
    const rows = db
      .query(
        `${data} SELECT label,count(${name === "Models and LoRAs" ? "DISTINCT path" : "*"}) amount FROM matches GROUP BY label ORDER BY amount DESC,label LIMIT 30`,
      )
      .all(values);
    const known = single
      ? coverage.total
      : db
          .query<{ n: number }, typeof values>(`${data} SELECT count(DISTINCT path) n FROM matches`)
          .get(values)!.n;
    return { name, known, rows };
  });
  return { coverage, sections };
}
