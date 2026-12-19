export type FingerprintRow = {
  path: string;
  version: string;
  exact: string | null;
  visual: string | null;
};
type Reference = Pick<FingerprintRow, "path" | "version">;
type Pair = { type: string; pair: string; count: number; items: Reference[] };
export type DuplicatePage = { matches: Pair[]; total: number; indexed: number };

function similar(a: string, b: string) {
  let distance = 0;
  for (let i = 0; i < 64; i++) if (a[i] !== b[i] && ++distance > 4) return false;
  return true;
}

// Input is in path order, so pair IDs and the representative of each exact
// copy group are stable across pages and worker restarts.
export function matchDuplicates(
  rows: Iterable<FingerprintRow>,
  dismissed: Set<string>,
  offset: number,
  filter: string,
): DuplicatePage {
  const matches: Pair[] = [];
  let total = 0,
    indexed = 0;
  let remainingDismissals = dismissed.size;
  const exact = new Map<string, Reference[]>();
  const visuals = new Map<string, Reference[]>();
  const bands = new Map<string, string[]>();
  function push(type: string, a: Reference, b: Reference, count = 2) {
    const inPage = total >= offset && matches.length < 24;
    if (!inPage && !remainingDismissals) {
      total++;
      return;
    }
    const pair = Bun.SHA256.hash(
      JSON.stringify([type, a.path, a.version, b.path, b.version]),
      "hex",
    );
    if (dismissed.has(pair)) {
      remainingDismissals--;
      return;
    }
    total++;
    if (inPage) matches.push({ type, pair, count, items: [a, b] });
  }
  for (const { path, version, exact: hash, visual } of rows) {
    indexed++;
    const item = { path, version };
    if (hash) {
      const group = exact.get(hash);
      if (group) {
        group.push(item);
        continue;
      }
      exact.set(hash, [item]);
    }
    if (!visual || filter === "Exact copy") continue;
    // With at most four differing bits, at least one of five disjoint
    // bands must agree. Keep every distinct fingerprint in each band.
    const candidates = new Set<string>();
    const previous = visuals.get(visual);
    for (let start = 0; start < 64; start += 13) {
      const key = start + ":" + visual.slice(start, start + 13);
      const band = bands.get(key) ?? [];
      for (const bits of band) candidates.add(bits);
      if (!previous) {
        band.push(visual);
        bands.set(key, band);
      }
    }
    for (const bits of candidates) {
      if (bits !== visual && !similar(bits, visual)) continue;
      const others = visuals.get(bits)!;
      // Uniform images can yield millions of pairs. Skip whole runs
      // outside the requested page without allocating pair objects.
      if (!remainingDismissals && (matches.length >= 24 || total + others.length <= offset)) {
        total += others.length;
        continue;
      }
      for (const other of others) push("Possible match", other, item);
    }
    if (previous) previous.push(item);
    else visuals.set(visual, [item]);
  }
  if (filter !== "Possible match")
    for (const group of exact.values())
      for (let i = 1; i < group.length; i++) push("Exact copy", group[0], group[i], group.length);
  return { matches, total, indexed };
}
