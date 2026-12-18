import type { GenerationModel, MediaDetails } from "../shared/library";

export type Difference = {
  section: string;
  label: string;
  a?: string;
  b?: string;
  prompt?: boolean;
};
export function compareDetails(left: MediaDetails, right: MediaDetails): Difference[] {
  const a = left.generation,
    b = right.generation;
  const rows: Difference[] = [];
  function texts(section: string, first: string[] = [], second: string[] = []) {
    for (let i = 0; i < Math.max(first.length, second.length); i++)
      rows.push({
        section,
        label: section + " " + (i + 1),
        a: first[i],
        b: second[i],
        prompt: true,
      });
  }
  texts("Prompt", a?.positive, b?.positive);
  texts("Text input", a?.textInputs, b?.textInputs);
  const remaining = [...(b?.models ?? [])];
  function model(m?: GenerationModel, n?: GenerationModel) {
    const basis = m?.hash && n?.hash ? "hash" : "name/version unverified";
    const prefix = (m ?? n)!.kind + " (" + basis + ")";
    for (const field of ["name", "hash", "version", "strength"] as const) {
      if (m?.[field] != null || n?.[field] != null)
        rows.push({
          section: "Models",
          label: prefix + " · " + field,
          a: m?.[field],
          b: n?.[field],
        });
    }
  }
  for (const m of a?.models ?? []) {
    let i = remaining.findIndex((n) => n.kind === m.kind && m.hash && m.hash === n.hash);
    if (i < 0)
      i = remaining.findIndex(
        (n) =>
          n.kind === m.kind && (!m.hash || !n.hash) && m.name === n.name && m.version === n.version,
      );
    model(m, i < 0 ? undefined : remaining.splice(i, 1)[0]);
  }
  for (const n of remaining) model(undefined, n);
  function fields(d: MediaDetails) {
    const result = new Map<string, { section: string; label: string; value: string }>();
    function add(section: string, label: string, value?: string, pass = 0) {
      if (value === undefined) return;
      let count = 0;
      const key = JSON.stringify([section, pass, label]);
      while (result.has(key + count)) count++;
      result.set(key + count, { section, label, value });
    }
    const g = d.generation;
    add("Workflow", "Source", g?.source);
    add("Workflow", "Title", g?.workflow?.title);
    add("Workflow", "Workflow nodes", g?.workflow?.nodes.toString());
    add("Workflow", "API graph nodes", g?.apiGraph?.nodes.toString());
    const passes = new Map<string, number>();
    for (const p of g?.passes ?? []) {
      const pass = (passes.get(p.label) ?? 0) + 1;
      passes.set(p.label, pass);
      for (const setting of p.settings)
        add("Sampling", p.label + " #" + pass + " · " + setting.label, setting.value, pass);
    }
    for (const s of g?.extraSettings ?? []) add("Extra", s.label, s.value);
    add("File", "Format", d.format);
    add("File", "Dimensions", d.width + " × " + d.height);
    return result;
  }
  texts("Negative prompt", a?.negative, b?.negative);
  const first = fields(left),
    second = fields(right);
  for (const key of new Set([...first.keys(), ...second.keys()])) {
    const { section, label } = (first.get(key) ?? second.get(key))!;
    rows.push({ section, label, a: first.get(key)?.value, b: second.get(key)?.value });
  }
  return rows;
}

// Bound the longest-common-subsequence table for unusually long prompts.
export function words(a: string, b: string) {
  const tokenize = (s: string) => s.match(/\s+|[\p{L}\p{M}\p{N}_]+|[^\s]/gu) ?? [];
  if (a.length + b.length > 16000) return null;
  const x = tokenize(a),
    y = tokenize(b);
  if ((x.length + 1) * (y.length + 1) > 250000) return null;
  const lengths = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--)
    for (let j = y.length - 1; j >= 0; j--) {
      lengths[i][j] =
        x[i] === y[j] ? 1 + lengths[i + 1][j + 1] : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
  const parts: { text: string; side: "a" | "b" | "both" }[] = [];
  let i = 0,
    j = 0;
  while (i < x.length || j < y.length) {
    if (x[i] === y[j]) {
      parts.push({ text: x[i++], side: "both" });
      j++;
    } else if (i < x.length && (j === y.length || lengths[i + 1][j] >= lengths[i][j + 1]))
      parts.push({ text: x[i++], side: "a" });
    else parts.push({ text: y[j++], side: "b" });
  }
  return parts;
}
