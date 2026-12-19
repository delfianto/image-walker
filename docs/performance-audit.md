# Image Walker architecture and performance audit

The biggest measured cost in browsing was a full metadata progress query on each page. On the 12,000-file fixture, that query alone took 1.90 ms of the 2.13 ms first Wall request. Once the index is current, pagination now spends most of its time retrieving the requested rows.

## Measurements

The baseline was commit `f244c13`. Both runs used the same benchmark script, Bun 1.4.5, local temporary storage on tmpfs and separate fresh databases. The metadata fixture contains 100 folders with 120 small PNGs each. Each image has one generation prompt and the same model. Measurements call the library in process. They exclude HTTP, image transfer, rendering, network storage, external services and video processing.

| Operation                                      | Baseline (ms) | Updated (ms) | Samples per build |
| ---------------------------------------------- | ------------: | -----------: | ----------------: |
| First browse including initial filesystem scan |        245.35 |       177.05 |                 1 |
| Refresh with no file changes                   |        119.71 |        34.50 |                 5 |
| Index status                                   |         1.903 |        0.001 |                31 |
| Root folder cards                              |         2.334 |        0.184 |                31 |
| Feed first page                                |         2.276 |        0.099 |                31 |
| Wall first page                                |         2.126 |        0.105 |                31 |
| Feed, all 200 pages                            |        492.43 |        36.08 |                 3 |
| Wall, all 200 pages                            |        494.58 |        31.57 |                 3 |
| Analytics                                      |         35.26 |        19.01 |                 5 |
| Model catalog                                  |         22.47 |        16.80 |                 5 |

Repeated measurements report medians. Initial browse returns before background metadata extraction finishes. Subsequent measurements wait for indexing to finish. The sub-millisecond results are sensitive to scheduling and timer noise. The model catalog result covers one repeated identity, so many distinct models and large sidecars need separate profiling.

A second fixture put all 12,000 files in one folder with identical timestamps and no generation metadata. Full Feed traversal fell from 474.42 to 36.98 ms and Wall from 463.03 to 36.22 ms. The production entry JavaScript changed from 266.12 to 195.75 KB, or 87.30 to 68.53 KB gzipped. Opening secondary views downloads additional chunks.

Run from the repository root with the locked dependencies installed.

```sh
bun scripts/benchmark-library.ts --metadata
bun scripts/benchmark-library.ts --tied
bun run check
bun test
bun run build
```

The script creates and removes a temporary library. To compare another revision, run the same script in a separate checkout of that revision with its dependencies installed.

## Findings addressed

| Area                 | Cause and change                                                                                                                                                                                                                                                                                                                                                        |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scan and snapshot    | Serial file stats and unconditional upserts made unchanged scans expensive. The scanner now runs up to 16 file checks per directory concurrently. It compares versions and writes only changed or added media and deletes missing paths in the snapshot transaction. Equal modification times use a deterministic cover path. Folder rollups still include descendants. |
| Index progress       | The metadata worker counts committed inserts after a snapshot recount. Changed snapshots and failed-row retries invalidate the counts. Unchanged scans can leave ongoing work alone. This assumes a single server owns each SQLite index.                                                                                                                               |
| Browse queries       | Unfiltered Feed and Wall reuse subtree totals. Disjoint index ranges preserve the mixed sort directions and path tie-breaker. Filtered requests evaluate their predicate before counting and pagination. One join fetches child covers with file revisions.                                                                                                             |
| Background work      | Browsing previously started up to 12 extra image inspections per page and retained an unbounded set of paths. Removing this work leaves metadata backfill and on-demand details sharing the bounded inspection cache. A first preview can now require a cold read.                                                                                                      |
| Thumbnail processing | A FIFO queue hands a free slot to one waiter. Cache pruning runs one pass at a time with bounded file operations. Path indexes on vectors and fingerprints support the deletion and replacement triggers.                                                                                                                                                               |
| Analytics and models | Counts avoid redundant distinct operations for single-valued labels. Multiple bucket values within one category now match any selection. Different categories intersect. The catalog ranks narrow rows before loading full model details. Concurrent model scans share work and pending ComfyUI calls are isolated by target.                                           |
| Client               | Secondary views and comparison load on demand. A scan timestamp refreshes the sidebar tree even if the number of top-level folders stays constant. Direct folder navigation skips a redundant root browse. Appending a page updates the path set incrementally. Analytics discards superseded responses.                                                                |

## Remaining risks, in priority order

1. **Large scans can stall interactive requests.** In `server/library.ts`, the first request after the 60-second interval still waits for the directory walk. Memory scales with total paths, and synchronous snapshot writes run on the Bun request thread. A network mount or mass import can dominate latency. Profile event-loop lag during refresh with concurrent browsing. A worker owning the write connection and a committed read snapshot would isolate this cost. Keep explicit refresh completion, root checks and failed-scan rollback intact.
2. **Deep scrolling retains every card.** `src/components/GalleryResults.vue` rebuilds Feed groups and `src/display.ts` recalculates masonry positions across all loaded items. Lazy image loading still leaves the DOM and Vue instances resident. Profile heap and frame time at 1,000 and 10,000 cards. Window rows with measured spacers while preserving keyboard focus, group headings, preview navigation and Back restoration.
3. **Duplicate review can miss near matches and block browsing.** `server/visual.ts` fetches all scoped fingerprints, rebuilds candidate lists on each page and caps each band at 32 candidates. A shared band does not guarantee that a matching candidate survives the cap. Keep exact hashes separate. Test dense buckets against a small exhaustive reference, then move candidate generation to a background job with versioned, paginated results. Similarity search in `server/similarity.ts` also reads every eligible vector per query.
4. **High-cardinality filters still repeat work.** Filtered pages recount their full result, analytics reevaluates the same scope across sections, and the catalog returns every matching model. Profile common combinations with real prompt and facet distributions before adding indexes. Any cached result must invalidate on metadata batches, favorites, ratings, membership changes and snapshot replacement.
5. **Peak work multiplies across libraries.** Each open library has its own thumbnail and indexing limits. Cache eviction still enumerates the directory and limits file count rather than bytes. Measure total native memory and disk usage under concurrent roots, large originals and video seeks. A process-wide queue with fair scheduling and byte-based eviction would give a firmer resource budget.
6. **Module dependencies complicate isolation.** `server/library.ts` opens the workspace, which imports its error class from the library. Workspace handlers also import validation from their caller. Moving errors and input validators into small independent modules would simplify worker extraction and tests. Keep one owner for schema migrations and snapshot invalidation.

## Verification scope

Automated tests cover refresh changes, ties across page boundaries, symlink exclusion, folder scope, metadata counts, model usage, concurrent scans and queue recovery after a failed job. Chromium checks at 1440 × 900 and 390 × 840 covered default Folders, nested navigation and Back, Feed auto-pagination to 85 items in two groups, keyboard preview open and close, Wall and loading all six secondary pages. These checks do not establish production latency on a NAS, video-heavy library or physical phone.
