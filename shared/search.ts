import type { MediaFilters } from "./library";
export const facetKinds = ["model", "lora", "sampler", "workflow", "source"] as const;
export const fields = [
  "filename",
  "seed",
  "steps",
  "width",
  "height",
  "orientation",
  "after",
  "before",
  "rating",
  "favorite",
  ...facetKinds,
] as const;
export type Field = (typeof fields)[number];
export type Rule = { field: Field; op: "=" | ">" | "<" | ">=" | "<="; value: string };
export function rule(token: string): Rule {
  const m = /^([a-z]+):(>=|<=|>|<|=)?(.+)$/su.exec(token);
  if (!m || !fields.some((f) => f === m[1]))
    throw new Error("Choose a known field and include a value, for example width:>=1024.");
  const field = m[1] as Field,
    op = (m[2] ?? "=") as Rule["op"],
    value = m[3];
  if (value.length > 240 || !value.trim()) throw new Error("Use 1 to 240 characters per value.");
  if (["width", "height", "steps", "rating"].includes(field)) {
    if (!/^\d{1,9}$/.test(value) || (field === "rating" && Number(value) > 5))
      throw new Error("Use a whole number. Ratings range from 0 to 5.");
  } else if (op !== "=") throw new Error("Use comparisons with width, height, steps or rating.");
  if (field === "seed" && !/^-?\d+$/.test(value))
    throw new Error("Enter a seed as decimal digits.");
  if (field === "favorite" && value !== "true")
    throw new Error("Use favorite:true or remove this filter.");
  if (field === "orientation" && !["portrait", "landscape", "square"].includes(value))
    throw new Error("Choose portrait, landscape or square.");
  if (field === "after" || field === "before") {
    const date = new Date(value);
    if (
      !/^\d{4}-\d\d-\d\d$/.test(value) ||
      !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== value
    )
      throw new Error("Use a valid UTC date such as 2026-01-01.");
  }
  return { field, op, value };
}
export function token(r: Rule) {
  return r.field + ":" + (r.op === "=" ? "" : r.op) + r.value;
}
export function advanced(source: string, base: MediaFilters): MediaFilters {
  if (source.length > 2048) throw new Error("Keep the search under 2048 characters.");
  const result: MediaFilters = { ...base, prompt: "", facets: {}, rules: [], favorite: false };
  const tokens = source.match(/(?:[^\s"\\]|\\.|"(?:[^"\\]|\\.)*")+/gu) ?? [];
  if (tokens.join("").replace(/\s/g, "") !== source.replace(/\s/g, ""))
    throw new Error("Close double quotes and escape backslashes.");
  if (tokens.length > 20) throw new Error("Use at most 20 search terms.");
  const free = [];
  for (const part of tokens) {
    const value = part.replace(/\\(.)|"/g, (_, escaped) => escaped ?? "");
    if (!part.includes(":") || part.startsWith('"')) {
      free.push(value);
      continue;
    }
    const r = rule(value);
    const kind = facetKinds.find((k) => k === r.field);
    if (kind) (result.facets[kind] ??= []).push(r.value);
    else if (r.field === "favorite") result.favorite = true;
    else result.rules!.push(r);
  }
  result.prompt = free.join(" ");
  if (result.prompt.length > 240) throw new Error("Use at most 240 prompt characters.");
  return result;
}
export function expression(filters: MediaFilters) {
  return [
    filters.prompt && JSON.stringify(filters.prompt),
    filters.favorite && "favorite:true",
    ...facetKinds.flatMap((k) => (filters.facets[k] ?? []).map((v) => k + ":" + JSON.stringify(v))),
    ...(filters.rules ?? []).map(
      (r) => r.field + ":" + (r.op === "=" ? "" : r.op) + JSON.stringify(r.value),
    ),
  ]
    .filter(Boolean)
    .join(" ");
}
