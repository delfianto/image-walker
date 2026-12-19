export async function forEachBounded<T>(
  entries: T[],
  limit: number,
  visit: (entry: T) => Promise<void>,
) {
  let index = 0;
  async function worker() {
    try {
      while (index < entries.length) await visit(entries[index++]);
    } catch (error) {
      index = entries.length;
      throw error;
    }
  }
  await Promise.all(Array.from({ length: Math.min(entries.length, limit) }, worker));
}

// Transfer a slot directly to the oldest waiter. This avoids waking the
// entire queue (and installing another round of promise handlers) per job.
export function limitConcurrency(limit: number) {
  let active = 0;
  const waiting = new Set<() => void>();
  return async function run<T>(work: () => Promise<T>): Promise<T> {
    if (active >= limit) await new Promise<void>((resolve) => waiting.add(resolve));
    else active++;
    try {
      return await work();
    } finally {
      const next = waiting.values().next().value;
      if (next) {
        waiting.delete(next);
        next();
      } else active--;
    }
  };
}
