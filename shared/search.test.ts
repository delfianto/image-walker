import { test, expect } from "bun:test";
import { advanced, expression } from "./search";
import { readMediaFilters, writeMediaFilters } from "./library";
const empty = { prompt: "", facets: {} };
test("advanced search preserves exact seeds, quotes, operators and legacy prompt text", () => {
  const terms = advanced(
    'lora:"Film Grain" steps:>25 seed:12345678901234567890 filename:"a_%" sunset',
    empty,
  );
  expect(advanced(expression(terms), empty)).toEqual(terms);
  const params = new URLSearchParams();
  writeMediaFilters(params, terms);
  expect(readMediaFilters(params).rules).toEqual(terms.rules);
  expect(readMediaFilters(new URLSearchParams("q=steps:5")).prompt).toBe("steps:5");
  for (const input of ['model:"open', "width:--2", "unknown:3", "after:2026-02-30"])
    expect(() => advanced(input, empty)).toThrow();
});
