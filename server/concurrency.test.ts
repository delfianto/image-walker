import { expect, test } from "bun:test";
import { limitConcurrency } from "../shared/concurrency";

test("a failed thumbnail job releases exactly one slot to the next waiter", async () => {
  const run = limitConcurrency(2);
  const started: number[] = [];
  let active = 0,
    peak = 0;
  const jobs = Array.from({ length: 12 }, (_, id) =>
    run(async () => {
      started.push(id);
      peak = Math.max(peak, ++active);
      try {
        await Bun.sleep(1);
        if (id === 0) throw Error("failed decode");
        return id;
      } finally {
        active--;
      }
    }),
  );
  const results = await Promise.allSettled(jobs);
  expect(peak).toBe(2);
  expect(started).toEqual(jobs.map((_, i) => i));
  expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
});
