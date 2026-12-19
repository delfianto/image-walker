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
    columnWidth,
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

// Group geometry is append-only between filter, density or width changes.
// Re-measure the last group because a new page can continue the same folder.
export function groupLayout(
  columns: number,
  stride: number,
  gap: number,
  heading: number,
  spacing: number,
) {
  const offsets: number[] = [];
  let height = 0;
  function update(groups: readonly { count: number }[]) {
    const start = Math.max(0, offsets.length - 1);
    for (let i = start; i < groups.length; i++) {
      if (i !== start || i === 0) offsets[i] = i === 0 ? 0 : height + spacing;
      height = offsets[i] + heading + Math.ceil(groups[i].count / columns) * stride - gap;
    }
  }
  function at(y: number) {
    let lo = 0,
      hi = offsets.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (offsets[mid] <= y) lo = mid + 1;
      else hi = mid;
    }
    return Math.max(0, lo - 1);
  }
  return {
    update,
    at,
    offsets,
    get height() {
      return height;
    },
  };
}
