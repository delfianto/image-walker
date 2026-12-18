import { test, expect } from "bun:test";
import { focal, zoomAt } from "./viewport";
test("fit centers small images and pan cannot expose empty edges", () => {
  expect(focal(0.9, 600, 200)).toBe(0.5);
  expect(focal(-1, 200, 500)).toBe(0.2);
  expect(focal(2, 200, 500)).toBe(0.8);
});
test("zoom preserves the image point under the cursor", () => {
  const center = zoomAt(0.4, 50, 500, 1000);
  expect(center + 50 / 1000).toBeCloseTo(0.4 + 50 / 500);
});
