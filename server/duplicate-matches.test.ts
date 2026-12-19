import { expect, test } from "bun:test";
import { matchDuplicates, type FingerprintRow } from "./duplicate-matches";

function row(path: string, ones: number[]): FingerprintRow {
  return {
    path,
    version: "1",
    exact: null,
    visual: Array.from({ length: 64 }, (_, i) => (ones.includes(i) ? "1" : "0")).join(""),
  };
}
test("dense bands find every four-bit neighbor across pages, even after 32 unrelated entries", () => {
  const rows = Array.from({ length: 40 }, (_, i) =>
    row("a" + String(i).padStart(2, "0"), [
      13,
      14,
      15,
      16,
      17,
      18,
      19,
      20,
      21,
      22,
      23,
      24,
      25 + (i % 39),
    ]),
  );
  rows.push(
    row("b", []),
    row("c", [13, 26, 39, 52]),
    row("d", [14, 27, 40, 53]),
    row("e", [1, 13, 26, 39, 52]),
  );
  const expected: string[] = [];
  for (let i = 0; i < rows.length; i++)
    for (let j = 0; j < i; j++) {
      const a = rows[j],
        b = rows[i];
      if ([...a.visual!].filter((bit, k) => bit !== b.visual![k]).length <= 4)
        expected.push(a.path + "-" + b.path);
    }
  const found: string[] = [];
  for (let offset = 0; offset < expected.length; offset += 24) {
    const { matches, total } = matchDuplicates(rows, new Set(), offset, "");
    expect(total).toBe(expected.length);
    found.push(...matches.map((m) => m.items.map((r) => r.path).join("-")));
  }
  expect(found.sort()).toEqual(expected.sort());
});
test("match filtering and dismissals are applied before pagination", () => {
  const rows = Array.from({ length: 10 }, (_, i) => row(String(i), []));
  rows.push({ ...row("x", []), exact: "same" }, { ...row("y", []), exact: "same" });
  const exact = matchDuplicates(rows, new Set(), 0, "Exact copy");
  expect(exact.total).toBe(1);
  expect(matchDuplicates(rows, new Set([exact.matches[0].pair]), 0, "Exact copy").total).toBe(0);
  expect(matchDuplicates(rows, new Set(), 48, "Possible match").matches).toHaveLength(7);
});
