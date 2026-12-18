export type Viewport = { zoom: number; x: number; y: number };
export const fitView: Viewport = { zoom: 1, x: 0.5, y: 0.5 };
export function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}
export function focal(value: number, viewport: number, rendered: number) {
  const edge = Math.min(0.5, viewport / (2 * rendered));
  return clamp(value, edge, 1 - edge);
}
export function zoomAt(center: number, offset: number, before: number, after: number) {
  return center + offset / before - offset / after;
}
