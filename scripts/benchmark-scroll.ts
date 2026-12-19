// Run against a local production build with a dedicated gallery.
// Playwright is optional and only needed by this benchmark.
const [view, count, port = "4180"] = Bun.argv.slice(2);
const pages = Number(count);
if (
  !["walk", "wall"].includes(view) ||
  !Number.isSafeInteger(pages) ||
  pages < 1 ||
  !/^\d+$/.test(port)
)
  throw Error("Usage: bun scripts/benchmark-scroll.ts <walk|wall> <pages> [port]");
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE ?? "playwright");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
try {
  const system = await browser.newBrowserCDPSession();
  const tab = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const cdp = await tab.context().newCDPSession(tab);
  tab.setDefaultTimeout(10000);
  const grid = tab.locator(".window-grid");
  const cards = grid.locator(".tile[data-path]");
  async function sample(page: number | string) {
    await cdp.send("HeapProfiler.collectGarbage");
    await Bun.sleep(100);
    const { usedSize } = await cdp.send("Runtime.getHeapUsage");
    const { nodes } = await cdp.send("Memory.getDOMCounters");
    const { processInfo } = await system.send("SystemInfo.getProcessInfo");
    let pss = 0;
    if (process.platform === "linux") {
      for (const { id } of processInfo) {
        const stats = await Bun.file(`/proc/${id}/smaps_rollup`)
          .text()
          .catch(() => "");
        pss += Number(stats.match(/^Pss:\s+(\d+)/m)?.[1] ?? 0);
      }
    }
    console.log({
      page,
      heapMiB: Number((usedSize / 1048576).toFixed(2)),
      nodes,
      cards: await cards.count(),
      headings: await grid.locator("h2").count(),
      pssMiB: pss ? Math.round(pss / 1024) : null,
    });
  }
  console.log(view, browser.version());
  await tab.addInitScript(() => performance.setResourceTimingBufferSize(10000));
  await tab.goto(`http://127.0.0.1:${port}/?view=${view}`);
  await cards.first().waitFor();
  await Bun.sleep(500);
  const first = await cards.first().getAttribute("data-path");
  await sample(1);
  for (let i = 2; i <= pages; i++) {
    const old = await grid.evaluate((el: HTMLElement) => el.offsetHeight);
    await tab.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await tab.waitForFunction(
      (height: number) =>
        document.querySelector<HTMLElement>(".window-grid")!.offsetHeight > height,
      old,
    );
    await Bun.sleep(110);
    if (i % Math.ceil(pages / 5) === 0 || i === pages) {
      await Bun.sleep(250);
      await sample(i);
    }
  }
  await tab.evaluate(() => scrollTo(0, 0));
  await tab.waitForFunction(
    (path: string) =>
      document.querySelector(".tile[data-path]")?.getAttribute("data-path") === path,
    first,
  );
  await Bun.sleep(1800);
  await sample("back");
} finally {
  await browser.close();
}
