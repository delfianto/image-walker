# Infinite scrolling and Chrome memory

## Results with windowed sections and responsive thumbnails

The production build ran against the same synthetic galleries described below. These are endpoint samples from individual traversals in Chromium at 1440 × 900 and device scale factor 1. Browser memory varies with cache state and memory pressure.

| Gallery                          | Previous browser PSS | Updated browser PSS | Previous live JS heap | Updated live JS heap |
| -------------------------------- | -------------------: | ------------------: | --------------------: | -------------------: |
| Wall, 3,000 square images        |              795 MiB |             488 MiB |              6.23 MiB |             5.75 MiB |
| Feed, 1,200 single-image folders |              458 MiB |             246 MiB |             23.41 MiB |             4.45 MiB |

Feed dropped from 31,828 DOM nodes to 873, with nine mounted headings. Wall used 240 px thumbnails and had 91 mounted cards. After returning to the top, browser PSS was 240 MiB for Feed and 487 MiB for Wall. An earlier run during implementation measured 160 MiB for Feed at the last page. These samples do not establish a memory ceiling or explain a 16 GB session.

- The gallery measures each grid once per layout change. Scroll updates run through animation frames and round the buffered viewport outwards in 64 px steps. Feed uses a binary search over section offsets. Folder cards and sidebar rows also render a window.
- The page cache targets seven 60-item pages. Visible cards, keyboard focus and the preview can keep additional pages alive. Backward scrolling uses the saved input cursor. Up to three viewport reads run at once and queued work skips pages that have left the viewport. A changed media snapshot invalidates old checkpoints.
- Two recent gallery locations retain layout information for history navigation. Cursor boundaries, sparse slots, folder metadata and masonry geometry still scale with scroll depth or library size. Selection and pins deliberately retain their items. Select loaded can fetch every evicted page.

## Profile of revision 1d07683

The production UI ran in fresh headless Chrome for Testing 156.0.8078.4 processes on Linux at 1440 × 900, device scale factor 1. Each experiment used a local temporary gallery. No extensions, open previews or videos were involved. Each row below represents one point in a single traversal. Results are rounded and platform-specific.

| Items loaded in Wall | Standard 480 px | Experimental 240 px | Thumbnail requests blocked | Live JS heap at 480 px | Mounted cards at 480 px |
| -------------------: | --------------: | ------------------: | -------------------------: | ---------------------: | ----------------------: |
|                   60 |         254 MiB |             214 MiB |                    207 MiB |               4.02 MiB |                      60 |
|                  600 |         743 MiB |             353 MiB |                    233 MiB |               5.37 MiB |                      98 |
|                1,200 |         757 MiB |             469 MiB |                    241 MiB |               5.59 MiB |                      98 |
|                1,800 |         764 MiB |             473 MiB |                    243 MiB |               5.82 MiB |                      98 |
|                2,400 |         781 MiB |             482 MiB |                    248 MiB |               6.02 MiB |                      98 |
|                3,000 |         795 MiB |             490 MiB |                    254 MiB |               6.23 MiB |                      98 |

The first three columns sum [Linux proportional set size](https://docs.kernel.org/filesystems/proc.html) across the processes reported by Chromium. This includes browser overhead, renderer and GPU processes. It does not measure dedicated GPU memory. The blocked run rendered fallback icons, so it is a diagnostic control.

A repeated 480 px run measured 796 MiB after returning to the top. A [simulated critical memory pressure notification](https://chromedevtools.github.io/devtools-protocol/tot/Memory/#method-simulatePressureNotification) reduced that to 276 MiB while the live JS heap stayed around 5.8 MiB. That indicates substantial reclaimable memory. It does not identify every allocation or establish a universal cache ceiling. Simulating pressure is a diagnostic step for isolated tests.

### Folder-heavy Feed

A separate fixture had 1,200 top-level folders with one image each. Jumping to the bottom of each page skipped many images. Only 216 thumbnail resource entries were recorded by the last sample. The sidebar included the top-level folders from the start.

| Items loaded | Browser PSS |   JS heap | DOM nodes | Mounted cards |
| -----------: | ----------: | --------: | --------: | ------------: |
|           60 |     236 MiB |  8.71 MiB |    13,517 |             7 |
|          600 |     342 MiB | 15.92 MiB |    22,232 |            11 |
|        1,200 |     458 MiB | 23.41 MiB |    31,828 |            11 |

Returning to the top and simulating memory pressure reduced PSS from 463 to 312 MiB. The JS heap remained at 23.36 MiB and the DOM count stayed at 31,768. The retained group structure is reachable application state. A heap snapshot would be needed to attribute retained bytes to individual components.

## Implementation patterns

### Limit image dimensions before decoding

At four bytes per pixel, a full RGBA buffer for a 480 × 480 image is about 900 KiB. A 240 × 240 buffer is 225 KiB. Actual allocations depend on the decoder, scale, caches and compositor. [web.dev explains image memory](https://web.dev/articles/compress-images), and [Chromium's decode cache](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/cc/tiles/gpu_image_decode_cache.cc) tracks memory separately from the JS heap.

- The thumbnail server accepts 160, 240, 320 and 480 px long edges and includes the size in the disk cache key. The default remains 480 px. Video posters use their existing cache.
- Media cards select [responsive images](https://web.dev/articles/serve-responsive-images) from the measured width, device pixel ratio and crop requirements. The preview filmstrip uses the smallest rendition.
- Keep originals on demand. [PhotoSwipe](https://photoswipe.com/options/#preload) limits adjacent slide loading by direction. Use a small preview budget and profile originals separately from scrolling.

### Bound the number of sections and observers

[Chrome's infinite scroller design](https://developer.chrome.com/blog/infinite-scroller) combines DOM reuse, placeholders and scroll anchoring. [Vue's performance guide](https://vuejs.org/guide/best-practices/performance.html#virtualize-large-lists) recommends rendering the viewport and a small margin. Image Walker applies this to groups as well as cards. The layout reserves height for unloaded items and keeps focused controls mounted.

- Build layout incrementally. An [Immich timeline issue](https://github.com/immich-app/immich/issues/28861) illustrates how eager geometry calculation inside a large time bucket can stall the browser even with grouped loading.

### Bound data independently of rendering

[TanStack Query's Vue guide](https://tanstack.com/query/latest/docs/framework/vue/guides/infinite-queries) pairs a page limit with forward and backward fetching. The same strategy works with the existing Bun API and Vue state without adding a dependency.

## How to repeat the investigation

With a production server running on localhost, use the command that matches the test gallery. The script uses an optional Playwright installation. Set `PLAYWRIGHT_MODULE` to its absolute module entry path if installed outside the project and `CHROMIUM_PATH` to override the default Chromium executable. Browser PSS requires readable Linux process statistics.

```sh
bun scripts/benchmark-scroll.ts wall 50 4180
bun scripts/benchmark-scroll.ts walk 20 4180
```

The script jumps to the bottom for each page, checks that the first item returns after scrolling back, and reports memory, nodes, cards and headings. The following steps also describe the original control experiments.

1. Build the app with Bun. Use an isolated library of 3,000 square 480 px JPEG files at distinct paths. The sample used 60 synthetic patterns repeated 50 times. Warm the thumbnail cache. The original smaller variant used an isolated server copy with both the Sharp size and cache key changed to 240.
2. Launch a fresh browser per variant. Use [Playwright CDP sessions](https://playwright.dev/python/docs/api/class-cdpsession) to collect browser process IDs and page metrics. For the control, block only thumbnail requests. Set the resource timing buffer to 10,000 entries in each run.
3. Open Wall and scroll to the document bottom once per 60-item page. Wait for the grid height to increase and another 110 ms. At checkpoints allow 250 ms to settle, collect garbage, wait 100 ms, and read `Runtime.getHeapUsage`, `Memory.getDOMCounters`, mounted tile count and each process's `/proc/<pid>/smaps_rollup`. Repeat in Feed with one file per folder, waiting for the grid height to increase as each page arrives.
4. Scroll back to the top, wait 1.8 seconds, measure again, then send a critical pressure notification in the test browser and resample after 1.2 seconds.
5. For a reported 16 GB session, use [Chrome Task Manager and heap snapshots](https://developer.chrome.com/docs/devtools/memory-problems) to separate the gallery tab, browser, GPU process and extensions. Compare live JS memory and OS footprint across repeated traversals of the same content. Record the view, number of folders, thumbnail density, device scale, preview usage and whether usage falls after closing the tab. A steady rise on repeated passes through identical content warrants retained-object and detached-element analysis.
