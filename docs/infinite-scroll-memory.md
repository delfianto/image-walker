# Infinite scrolling and Chrome memory

## What to change first

1. **Serve thumbnails sized for the grid.** In a 3,000-image Wall run, an experimental 240 px rendition reduced Chromium's measured footprint from 795 to 490 MiB. Keep 480 px for larger cards and high-density screens. This experiment did not establish the cause of a reported 16 GB footprint.
2. **Window folder sections as well as individual cards.** Feed keeps a heading, grid, measurement element and observers for every loaded folder. A 1,200-folder test reached 31,828 DOM nodes with just 11 mounted media cards.
3. **Put a limit on retained page data.** Image Walker already windows the visible cards. The media array, path set, Feed groups and masonry coordinates still grow with scroll depth. Page eviction will also need backward loading, selection and position restoration.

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

- In `server/library.ts`, support a small allowlist of rendition sizes and include the chosen size in the cache key. Avoid arbitrary sizes that fragment the disk cache. Preserve the current default and video poster behavior.
- In `shared/library.ts` and `MediaCard.vue`, supply [responsive image candidates](https://web.dev/articles/serve-responsive-images) or select the smallest adequate rendition using measured slot size and device pixel ratio. Account for cropping and portrait aspect ratios. Test density changes and 2× screens before switching defaults.
- Keep originals on demand. [PhotoSwipe](https://photoswipe.com/options/#preload) limits adjacent slide loading by direction. Use a small preview budget and profile originals separately from scrolling.

### Bound the number of sections and observers

[Chrome's infinite scroller design](https://developer.chrome.com/blog/infinite-scroller) combines DOM reuse, placeholders and scroll anchoring. [Vue's performance guide](https://vuejs.org/guide/best-practices/performance.html#virtualize-large-lists) recommends rendering the viewport and a small margin. Image Walker does this for tiles within each grid.

- Replace the unbounded section loop in `GalleryResults.vue` with a window of visible groups. Keep compact height estimates for distant groups and preserve the first visible path and pixel offset when correcting measurements. Use shared observers for active grids. A single large folder still needs tile windowing.
- Apply the same principle to `GallerySidebar.vue` and the Folders cover grid for very wide directories. Preserve focused controls, breadcrumb navigation, group headings and keyboard order.
- Build layout incrementally. An [Immich timeline issue](https://github.com/immich-app/immich/issues/28861) illustrates how eager geometry calculation inside a large time bucket can stall the browser even with grouped loading.

### Bound data independently of rendering

[TanStack Query's Vue guide](https://tanstack.com/query/latest/docs/framework/vue/guides/infinite-queries) pairs a page limit with forward and backward fetching. The same strategy works with the existing Bun API and Vue state without adding a dependency.

- Start by testing a rolling window of seven 60-item pages. Keep cursor checkpoints and compact layout summaries outside the window. Use the saved input cursor to reload an evicted page. Invalidate checkpoints on scope, sort, filter or snapshot changes.
- `src/library.ts` currently appends to the media array and path set. Evict them together. Keep stable references for selected items and pins. Preserve the semantics of selecting all loaded items and range selection across evicted pages.
- `src/navigation.ts` restores position by replaying earlier pages. Restore by saved anchor and cursor instead. Check preview stepping in both directions, automatic pagination, keyboard focus and Back/Forward before adopting eviction.

## How to repeat the investigation

1. Build the app with Bun. Use an isolated library of 3,000 square 480 px JPEG files at distinct paths. The sample used 60 synthetic patterns repeated 50 times. Warm the thumbnail cache. For the smaller variant use an isolated server copy with both the Sharp size and cache key changed to 240.
2. Launch a fresh browser per variant. Use [Playwright CDP sessions](https://playwright.dev/python/docs/api/class-cdpsession) to collect browser process IDs and page metrics. For the control, block only thumbnail requests. Set the resource timing buffer to 10,000 entries in each run.
3. Open Wall and scroll to the document bottom once per 60-item page. Wait for the grid height to increase and another 110 ms. At checkpoints allow 250 ms to settle, collect garbage, wait 100 ms, and read `Runtime.getHeapUsage`, `Memory.getDOMCounters`, mounted tile count and each process's `/proc/<pid>/smaps_rollup`. Repeat in Feed with one file per folder, waiting for the group count to increase instead.
4. Scroll back to the top, wait 1.8 seconds, measure again, then send a critical pressure notification in the test browser and resample after 1.2 seconds.
5. For a reported 16 GB session, use [Chrome Task Manager and heap snapshots](https://developer.chrome.com/docs/devtools/memory-problems) to separate the gallery tab, browser, GPU process and extensions. Compare live JS memory and OS footprint across repeated traversals of the same content. Record the view, number of folders, thumbnail density, device scale, preview usage and whether usage falls after closing the tab. A steady rise on repeated passes through identical content warrants retained-object and detached-element analysis.
