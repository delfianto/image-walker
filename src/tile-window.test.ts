import { expect, test } from "bun:test";
import { gridWindow, masonryLayout } from "./tile-window";

test("grid windows clamp partial rows and offscreen groups", () => {
  expect(gridWindow(11, 4, 100, -100, 100)).toEqual([0, 1, 2, 3]);
  expect(gridWindow(11, 4, 100, 199, 300)).toEqual([4, 5, 6, 7, 8, 9, 10]);
  expect(gridWindow(11, 4, 100, 301, 400)).toEqual([]);
  expect(gridWindow(12000, 6, 100, 90000, 91000)).toHaveLength(60);
});
test("masonry keeps tall cells and returns visible cards in source order across appends", () => {
  const layout = masonryLayout(204, 100);
  layout.append({ width: 1, height: 10 });
  for (let i = 0; i < 9; i++) layout.append({});
  expect(layout.visible(500, 600)).toEqual([0, 5, 6]);
  expect(layout.visible(1100, 1200)).toEqual([]);
  for (let i = 0; i < 1000; i++) layout.append({});
  expect(layout.visible(1100, 1200).length).toBeGreaterThan(0);
  expect(layout.visible(500, 600)).toEqual([0, 5, 6]);
});
