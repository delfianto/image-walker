type Dimensions = { width?: number | null; height?: number | null };

export function gridWindow(
  length: number,
  columns: number,
  stride: number,
  top: number,
  bottom: number,
) {
  const start = Math.max(0, Math.floor(top / stride) * columns);
  const end = Math.min(length, Math.ceil(bottom / stride) * columns);
  return Array.from({ length: Math.max(0, end - start) }, (_, i) => start + i);
}

// Each column is sorted by vertical position. Search columns independently
// so a tall image that starts well above the viewport remains visible.
export function masonryLayout(width: number, minWidth: number) {
  const gap = 4;
  const count = Math.max(1, Math.floor((width + gap) / (minWidth + gap)));
  const columnWidth = (width - gap * (count - 1)) / count;
  const columns = Array.from({ length: count }, () => ({ height: 0, indices: [] as number[] }));
  const cells: { top: number; height: number; left: number }[] = [];
  function append(item: Dimensions) {
    const col = columns.reduce((a, b) => (a.height <= b.height ? a : b));
    const ratio = item.width && item.height ? item.height / item.width : 1;
    const height = Math.max(80, columnWidth * ratio);
    col.indices.push(cells.length);
    cells.push({ top: col.height, height, left: columns.indexOf(col) * (columnWidth + gap) });
    col.height += height + gap;
  }
  function visible(top: number, bottom: number) {
    const result: number[] = [];
    for (const { indices } of columns) {
      let low = 0,
        high = indices.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        const cell = cells[indices[mid]];
        if (cell.top + cell.height <= top) low = mid + 1;
        else high = mid;
      }
      for (let i = low; i < indices.length && cells[indices[i]].top < bottom; i++)
        result.push(indices[i]);
    }
    return result.sort((a, b) => a - b);
  }
  function style(index: number) {
    const { top, left, height } = cells[index];
    return { top: top + "px", left: left + "px", width: columnWidth + "px", height: height + "px" };
  }
  return {
    append,
    visible,
    style,
    get length() {
      return cells.length;
    },
    get height() {
      return Math.max(...columns.map((c) => c.height));
    },
  };
}
