import type { Stats } from "node:fs";
export function mediaVersion({ dev, ino, size, mtimeMs, ctimeMs }: Stats) {
  return JSON.stringify([dev, ino, size, mtimeMs, ctimeMs]);
}
