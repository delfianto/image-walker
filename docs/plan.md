# Image Walker enhancement plan

**Goal** — Help people find a generation, compare alternatives, keep the best results and reuse the settings that produced them. Opening the app should still take someone directly to their folders.

**Status** — All 18 milestones have been implemented. The [UI tour](ui-tour.md) covers the controls. See [setup](../README.md) for optional integrations.

The [CyberHub Desktop feature overview](https://civarchive.com/models/3086393?modelVersionId=3521330) inspired the comparison, organization and prompt reuse ideas. The [Image Walker UI tour](ui-tour.md) documents the starting point. Routes, schemas, limits and shortcuts below are proposed designs. Record changes to those decisions here as work proceeds.

## Completion tracker

Each row represents one independently verifiable milestone. Mark a row complete only when its checklist, acceptance criteria and applicable [verification checks](#verification-checks) pass. Checkboxes inside the detailed sections track tasks, not additional milestones.

**Overall — 18/18 complete** · **First release — 5/5** · **Remaining P0 — 2/2** · **P1 — 5/5** · **P2 — 6/6**

| Done | ID  | Milestone                                                                          | Priority | Depends on                   | Effort | Status | Evidence                                                                                                                                                                     |
| ---- | --- | ---------------------------------------------------------------------------------- | -------- | ---------------------------- | ------ | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [x]  | A1  | [Multi-select and action bar](#a1-multi-select-and-action-bar)                     | P0       | —                            | M      | Done   | [167ad5a](https://github.com/delfianto/image-walker/commit/167ad5a) Chromium 1280/320, Feed range across pages, keyboard preview, 17 tests                                   |
| [x]  | A2  | [Favorites and durable storage](#a2-favorites-and-durable-storage)                 | P0       | A1 for bulk actions          | M      | Done   | [a4169d4](https://github.com/delfianto/image-walker/commit/a4169d4) server/favorites.test.ts, generation-index tests, upgraded database, dev and production Chromium         |
| [x]  | A3  | [Image viewer controls](#a3-image-viewer-controls)                                 | P0       | —                            | M      | Done   | [218ce5c](https://github.com/delfianto/image-walker/commit/218ce5c) src/viewport.test.ts, desktop and mobile zoom, fullscreen, EXIF rotation, video and exact seed clipboard |
| [x]  | A4  | [Compare two images](#a4-compare-two-images)                                       | P0       | A1, A3                       | M      | Done   | [eae556f](https://github.com/delfianto/image-walker/commit/eae556f) src/compare.test.ts, Chromium cross-folder pins, compare, swap, focus return and linked zoom             |
| [x]  | A5  | [First release verification](#a5-first-release-verification)                       | P0       | A1–A4                        | S      | Done   | [ea33d42](https://github.com/delfianto/image-walker/commit/ea33d42) Production build eae556f, see first release evidence record                                              |
| [x]  | B1  | [Gallery customization](#b1-gallery-customization)                                 | P0       | —                            | M      | Done   | [d41c5ba](https://github.com/delfianto/image-walker/commit/d41c5ba) Indexed summary test, Chromium display settings, 320 px overflow, resize, 1945 px Back restoration       |
| [x]  | B2  | [Advanced comparison and review](#b2-advanced-comparison-and-review)               | P0       | A4                           | M      | Done   | [f0ffe01](https://github.com/delfianto/image-walker/commit/f0ffe01) Chromium 1280/320, four panes, active pair, slider endpoints, slideshow pause and page boundary          |
| [x]  | C1  | [Tags, ratings and collections](#c1-tags-ratings-and-collections)                  | P1       | A2                           | M      | Done   | `d8b6974` workspace.test.ts, Chromium 1280/320, 26 tests                                                                                                                     |
| [x]  | C2  | [Advanced search and saved searches](#c2-advanced-search-and-saved-searches)       | P1       | C1 for organization filters  | L      | Done   | `0dc0fcd` search.test.ts and production saved search with 20-digit seed, 27 tests                                                                                            |
| [x]  | C3  | [Model explorer](#c3-model-explorer)                                               | P1       | C2 for exact model filtering | M      | Done   | `61282ed` Chromium model gallery counts and sampler statistics, two distinct Oak hashes                                                                                      |
| [x]  | C4  | [Prompt library](#c4-prompt-library)                                               | P1       | A2, C1                       | M      | Done   | `0ceffda` Mobile prompt save and reopen, workflow byte equality after replacement, exact seed                                                                                |
| [x]  | C5  | [Review history and workflow shortcuts](#c5-review-history-and-workflow-shortcuts) | P1       | A4, C1, C2                   | S      | Done   | `95187ea` Chromium keyboard review, history opt-in, clear and text-entry checks                                                                                              |
| [x]  | D1  | [Duplicate detection](#d1-duplicate-detection)                                     | P2       | A4                           | L      | Done   | `cb7f378` Seven transformation fixtures, comparison and persistent dismissal after restart                                                                                   |
| [x]  | D2  | [Visual similarity](#d2-visual-similarity)                                         | P2       | C2                           | L      | Done   | `a753bed` Local CPU benchmark, opt-in and disabled states, source exclusion and index removal                                                                                |
| [x]  | D3  | [Generation analytics](#d3-generation-analytics)                                   | P2       | C3                           | M      | Done   | `f6c8af3` Scoped Euler total and linked gallery matched. 30,000-row synthetic SQLite plans and summary took 44 ms locally.                                                   |
| [x]  | D4  | [Local model inventory](#d4-local-model-inventory)                                 | P2       | C3                           | L      | Done   | `b4652ea` 28 tests, sidecar hashes, missing roots, symlinks, renamed weights and mobile-accessible check                                                                     |
| [x]  | D5  | [ComfyUI handoff](#d5-comfyui-handoff)                                             | P2       | C4                           | L      | Done   | `b99fdb8` 29 tests including mock receiver, browser cancel and confirmed byte-identical handoff                                                                              |
| [x]  | D6  | [Multiple library roots](#d6-multiple-library-roots)                               | P2       | A2, C2                       | L      | Done   | `6064f77` 31 tests, two libraries with matching paths, offline third root, browser 1280 and 320, cursor and favorite isolation                                               |

### How to maintain the tracker

1. Set a row to **In progress** when work starts. If blocked, record the blocker and the next decision in Evidence.
2. Check off individual tasks as they land. Use **In review** while testing. Keep the row unchecked if any acceptance criterion fails.
3. When verified, change the row marker to `[x]`, set **Done**, link a commit or PR and the test results, and update both relevant counts above. Reopen the row and adjust counts if a regression invalidates it.
4. Record scope changes and deferred items in the [decision log](#decision-log). Do not count deferred work as complete.

Effort estimates are relative. **S** covers a focused change or verification pass, **M** spans several components or one API slice, and **L** includes substantial indexing, integration or migration work. Dependencies describe functional prerequisites. A1 and A3 can start independently.

## Product and engineering boundaries

- A fresh visit opens **Folders** with covers, counts and direct media. Keep **Folders**, **Feed** and **Wall** in the sidebar. Add Favorites as a filter and Compare as a temporary workspace. Neither changes the default landing page.
- Preserve relative folder links, breadcrumbs, browser history and scoped filters. Feed uses `walk` internally. Continue using `shared/gallery-route.ts` to read and generate URLs.
- Keep the current folder when switching views. Search and filters include its descendants. Unfiltered Folders shows direct media only. Feed groups by folder and orders by folder, modification time descending, then path. Wall orders by modification time descending, then path.
- Apply filters in SQLite before counting or paging. Combine selected values within a category with OR and different categories with AND. Keep counts, facets and page results consistent. Deduplicate matches from many-to-many joins.
- Use the existing light and dark tokens in `src/style.css`. Reuse media cards, dialogs, controls and visible keyboard focus. Keep primary actions reachable on touchscreens without hover. Give each icon button an accessible name and each toggle an exposed state.
- Keep originals read-only and data under `IMAGE_WALKER_DATA`. Retain local binding, root containment checks, symlink exclusions, transactional refresh, bounded caches and coalesced work. Preserve video range requests and bounded FFmpeg jobs.
- Keep full details, original files and workflow exports on demand. Metadata extraction belongs in `server/metadata.ts`, normalization in `server/generation.ts` and searchable fields in `server/generation-index.ts`. Bump the parser version when persisted normalization changes. Invalidate derived records when a file version changes.
- Preserve precise seed strings, multiple sampling passes and save-branch attribution. Label unknown values and ambiguous outputs. Never infer a missing parameter from a neighboring file.
- First-release features must work offline with Civitai lookup disabled. No automatic uploads, model downloads, generation jobs, file moves or deletion actions are part of this plan.

## First release

A person can browse a nested folder, pin one image, find a second in Wall, compare their prompts and settings, inspect fine details, favorite the preferred result and return to the same place in the gallery.

### A1 Multi-select and action bar

**Design** — Keep normal tile activation opening the preview. Make selection an explicit action. Support images and videos in a mixed selection.

- [x] Add a selection composable owned by `src/App.vue`. Store lightweight item references keyed by library and relative path. Preserve insertion order and record the file version used for each selection.
- [x] Add a **Select** control on `MediaCard.vue` alongside its preview trigger. Avoid nested interactive elements. In selection mode, tapping a tile toggles its selection. Provide a distinct **Preview** action.
- [x] Support Shift-click ranges across loaded items in the current order, including across Feed groups. Reset the range anchor when the result set changes. Do not silently fetch unloaded pages.
- [x] Show a sticky bar with a selected count, **Select loaded**, **Clear selection** and available actions. Add Favorite in A2 and Compare in A4. Explain disabled actions, including mixed video selections.
- [x] Keep selection during automatic pagination. Clear ordinary selection on folder, view or filter changes. Comparison pins survive those changes. Announce the change to assistive technology.
- [x] Reconcile after refresh. Remove missing or changed references, report how many were removed and keep valid selections. Close the bar when the count reaches zero.
- [x] Keep the bar above mobile safe areas and leave enough bottom spacing to reach the last row. Return focus to the initiating tile on dismissal when it remains available.

**Acceptance** — Select across two loaded pages, deselect one item, preview another and return. The count and highlight remain accurate. Select loaded never includes unseen pages. Escape closes the topmost dialog before clearing selection. A fresh visit starts with no selection.

### A2 Favorites and durable storage

**Design** — A favorite belongs to the configured library and is visible to all clients of this server. Explain this shared scope in the UI. The current server has no user accounts. Keep browser preferences separate.

#### Storage and identity

- [x] Inspect the current root-change and snapshot transactions in `server/library.ts`. Store authored data separately from disposable index rows. Document the backup and restore procedure before shipping writes.
- [x] Assign a stable, opaque library ID to each canonical configured root. Keep the mapping in writable storage. Never expose absolute server paths as browser storage keys or accepted mutation targets.
- [x] Add a versioned, repeatable migration for an annotation table keyed by library ID, relative path and file version. Include favorite state and update time. Index favorite lookups by library and state. Verify an upgrade from an existing populated database.
- [x] Expose an opaque revision derived from the scanner's `file_version` on media items. Inspect how it changes on rescan, rename and replacement. Treat it as a freshness check, never as authorization or a content hash.
- [x] Preserve annotations for unchanged items. Hide stale records on replacement, deletion or root switch. Retain unmatched records for recovery. Do not guess move identity from filenames or timestamps. Offer explicit relinking later if needed.
- [x] Confirm a failed migration rolls back without changing the current index or annotations. Ensure documented cache cleanup cannot discard favorites.

#### Proposed HTTP contract

| Operation | Request                                      | Expected result                                                                               |
| --------- | -------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Browse    | Existing `GET /api/library`                  | Each returned item includes `favorite` and `revision`. No per-tile HTTP requests.             |
| Filter    | Add `favorite=1` to browse and facet queries | Scoped matches, counts and cursor use the same predicate.                                     |
| Set state | `PUT /api/favorites` with JSON below         | Return the applied state and affected paths after commit. Repeating the same request is safe. |

```json
{
  "libraryId": "lib-01",
  "favorite": true,
  "items": [
    { "path": "portraits/a.png", "revision": "rev-a" },
    { "path": "portraits/b.png", "revision": "rev-b" }
  ]
}
```

- [x] Update `shared/library.ts`, browse serialization, filter parsing, filter detection, URL writing and route tests together. Return the active library ID with browse results.
- [x] In `server/index.ts`, allow PUT only for the new endpoint. Preserve GET/HEAD behavior elsewhere. Require JSON, enforce same-origin writes including the development proxy, and reject untrusted origins. Do not enable permissive CORS. Test both development and production requests.
- [x] Start with a maximum of 100 unique items per request and a bounded body size. Reject malformed values, conflicting duplicates, absolute paths, traversal, unindexed paths and stale revisions. Validate against the active library in the same transaction as the write.
- [x] Return actionable errors for invalid input (400), forbidden origin (403), stale library or item (409) and oversized batches (413). Keep each request atomic. For larger selections, process bounded batches and report committed, failed and unattempted counts separately.
- [x] Apply the favorite predicate in the shared SQLite query path. Test favorites with prompt, media type and model filters, including results spanning a page boundary.

#### Interface

- [x] Add a heart toggle to cards and preview plus explicit **Add to favorites** and **Remove from favorites** bulk actions. Keep favorite state synchronized across visible instances.
- [x] Serialize rapid changes per item or disable the toggle while pending. On failure, restore the last confirmed state, retain failed selections and offer **Retry**.
- [x] Add a sidebar **Favorites** filter that preserves view, folder and other filters. Show a removable chip. Offer **Search entire library** when a nested scope has no favorites.
- [x] When removing an item inside Favorites, reconcile counts and refill the visible page. Preserve preview focus by path if possible. If the last result disappears, show an empty state with **Clear favorites filter**.

**Acceptance** — Favorite an image and video, restart the server and find both through the filter. A rejected mixed batch leaves every item unchanged. Replacing a file at the same path cannot transfer a favorite to unrelated media. Switching roots cannot reveal another library's favorites.

### A3 Image viewer controls

**Design** — Extract a reusable image viewport from `MediaPreview.vue` for the preview and comparison panes. Leave playback, poster and native video controls intact.

- [x] Implement **Fit**, **Actual size**, zoom in/out, a readable percentage and reset. Define 100% as one image pixel per CSS pixel. Fit on open and reset when the active image changes.
- [x] Zoom around the pointer with the wheel and around the midpoint for pinch gestures. Support keyboard controls and touch buttons. Avoid capturing scrolling in the details panel.
- [x] Pan with pointer capture when zoomed. Clamp offsets to keep the image reachable, recalculate bounds after resize and release capture on cancellation.
- [x] Add **Fullscreen** with feature detection and a usable fallback. Restore prior panel state and focus on exit. Ensure Escape exits fullscreen before closing the preview.
- [x] Add a keyboard-operable desktop details divider. Persist a bounded width locally, ignore invalid values and stack details underneath the media on narrow screens.
- [x] Keep arrows, filmstrip, download and workflow actions available. Handle slow loads and decoding failures with **Retry** or **Next image**. Discard late loads for a previous image.
- [x] Add **Copy generation settings** using labeled, available fields. Preserve exact strings and pass ordering. Keep individual prompt copy, raw data and original workflow export separate. Report clipboard failure and offer selectable text.

**Acceptance** — Test a small image, a large portrait, a landscape, a rotated photo and a video. Zooming, resizing and switching between them leaves no stale transform. Keyboard-only users can open, inspect, reset and close the preview. A phone can scroll through details without moving the image.

### A4 Compare two images

**Design** — Start with two image slots, A and B. Let people compare a pair selected together or pin one image while looking for another. Comparison is temporary and local to the open tab.

- [x] Add **Pin for comparison** to preview and **Compare** to the selection bar. Enable immediate comparison for exactly two distinct images. Explain how to replace a pin if both slots are filled.
- [x] Show a compact tray with thumbnails, names, remove controls and **Open comparison**. Retain pins across folder navigation, searches, pagination and view switches. Clear on library change. Detect a stale pin before displaying its replacement.
- [x] Add a comparison dialog with equal-width panes on desktop and a labeled A/B switcher on small screens. Provide **Swap**, **Replace**, **Favorite**, **Remove** and **Close**. Restore the previous gallery or preview and its focus on close.
- [x] Reuse the A3 viewport. Default to independent Fit. Offer **Link zoom and pan** using a shared focal point expressed as fractions of image width and height, and a zoom multiplier relative to each pane's Fit. Clamp each pane independently.
- [x] Fetch details only for active comparison items through the existing media URL helper. Cancel obsolete requests on replacement. A failure in one pane keeps the other usable and offers a per-pane retry.
- [x] Put image content first, followed by positive prompts and models. Offer **Only show differences** and collapsible negative prompts, sampling passes, extra parameters and file information.
- [x] Build a pure comparison function over `MediaDetails`. Separate semantic comparison from rendering. Include fixtures for missing metadata, repeated LoRAs, multiple passes, exact seeds, Unicode prompts and ambiguous outputs.
- [x] Show word-level prompt additions and removals with accessible labels and styling beyond color. Preserve original prompt text for copying. Cap expensive comparisons and fall back to showing both full prompts for exceptionally long inputs.

#### Difference rules

| Field                         | How to align                                                                 | What to show                                                                            |
| ----------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Positive and negative prompts | Category and position in the ordered text arrays                             | Changed spans, added blocks and missing blocks                                          |
| Checkpoint and LoRA           | Kind and hash when available, otherwise a clearly labeled name/version match | Name, version, hash and strength separately, including repeated occurrences             |
| Sampling settings             | Pass label and occurrence, then setting label and occurrence                 | Exact displayed strings, including seeds larger than JavaScript's safe integer range    |
| Workflow                      | Available title, node count and graph availability                           | Summary differences only. Matching summaries do not establish identical graphs.         |
| Output                        | Width, height, format and byte size                                          | Differences in file characteristics separately from generation settings                 |
| Unknown data                  | Distinguish unavailable, failed to load and recorded empty values            | Explain incomplete results. Never present two failed requests as identical generations. |

**Acceptance** — Pin A in one folder and B in another. With a fixture pair differing only in steps and LoRA strength, the generation differences show just those changes. Swapping reverses additions and removals. A plain JPEG can still be compared visually. Closing restores scroll position, active filters and keyboard focus.

### A5 First release verification

- [x] Complete all applicable checks in [Verification checks](#verification-checks) for A1–A4. Attach results, including any browser-specific limitations.
- [x] Verify the end-to-end scenario at the start of this release on desktop and mobile. Repeat it with Civitai disabled and a partially indexed library.
- [x] Confirm that no selected item, pin, pending request or annotation leaks across roots and that no original file was modified.
- [x] Update the [UI tour](ui-tour.md), screenshots and [README](../README.md) with controls, shared favorites scope, offline behavior, backup steps and limitations around moved files.
- [x] Test upgrading a copy of an existing data directory, restoring its backup and reopening with the previous build. Record the tested versions and recovery steps.

**Acceptance** — A1–A4 are Done, the release checks have evidence, and any remaining issues are documented with an explicit disposition. Data loss, broken navigation, failed migrations and inaccessible primary actions block release.

## Remaining P0 enhancements

### B1 Gallery customization

- [x] Add a compact display menu near search. Include a labeled thumbnail size slider, reset, optional overlay fields and layout choice. Keep the view switcher in the sidebar.
- [x] Persist preferences per browser and per view where appropriate. Use current sizes and layout as defaults. Clamp invalid values and keep the gallery usable if storage is unavailable.
- [x] Collapse the desktop sidebar to an icon rail with labels on focus and hover. Preserve the existing mobile rail, active view indicator, theme control and folder access.
- [x] Keep search and active filters accessible during long scrolls. Limit sticky content on phones. Ensure focused tiles and the selection bar are never obscured.
- [x] Offer optional model, dimensions and favorite overlays. Source summaries from the page response and index. Avoid fetching details for every card. Preserve video indicators and keep Wall uncluttered by default.
- [x] Prototype an optional aspect-ratio-preserving masonry layout for Wall. Reserve space using indexed dimensions and fall back to a regular tile when dimensions are unknown. Keep DOM and keyboard navigation in result order.
- [x] Test resizing during pagination, scroll restoration on Back and changing density with an open selection. Defer masonry if it disrupts newest-first browsing or causes large layout shifts.

**Acceptance** — Change density, collapse the sidebar, reload and reset. Preferences survive reload and reset restores today's defaults. No horizontal overflow at 320 CSS pixels. A network trace shows no new per-card details calls.

### B2 Advanced comparison and review

- [x] Extend the A4 tray to four images. Pair each candidate with a selectable reference. Support a 2×2 desktop grid and a mobile reference/candidate switcher. Preserve stable labels when removing a slot.
- [x] Add a two-image before/after slider with keyboard and pointer control. Use a shared canvas with proportional scaling, visible padding and a reset. Never stretch one image to match another.
- [x] Cap simultaneous full-resolution loads. Start with thumbnails and load originals for visible panes on demand. Release unused image resources when closing or replacing a pane.
- [x] Add an opt-in preview slideshow with play, pause, adjustable interval and a clear end state. Pause on tab hide, manual inspection or load failure. Respect reduced motion and skip videos in the initial image-only slideshow.
- [x] Use the existing pagination path when reaching the last loaded item. Wait for the next image to load before restarting the timer. Stop when the folder or filter changes.

**Acceptance** — Four images with different aspect ratios remain readable. The slider works at either extreme and at the midpoint. Switching references updates the diff. The slideshow progresses across a page boundary without duplicate requests and stops on close.

## P1 Organization and discovery

### C1 Tags, ratings and collections

- [x] Extend A2 storage with optional ratings from 1 to 5, named tags, named collections and unique membership records. Keep an unrated state distinct from one star. Scope every relation to its library.
- [x] Define trimming, case matching, Unicode handling, length limits and duplicate-name errors. Preserve original display spelling. Index membership lookups in both directions.
- [x] Add create, rename and remove actions. Explain how many memberships will change before removing a tag or collection. Never modify original files. Keep empty manual collections visible.
- [x] Offer bulk **Add tags**, **Remove tags**, **Rate**, **Clear rating** and **Add to collection** with mixed-state indicators. Reuse A2 validation, transaction boundaries and failure handling.
- [x] Add collection links with covers and counts. Show the current scope and provide a deliberate way to open a collection across the whole library. Support filter chips for tag, collection and rating.
- [x] Test memberships across restarts, stale file revisions and root changes. Keep manual memberships separate from the rule-based collections defined in C2.

**Acceptance** — Add one image to two collections, rename a tag, change a mixed selection's rating and remove a collection. The image and its other memberships remain intact. Multiple overlapping memberships never duplicate a result or inflate its count.

### C2 Advanced search and saved searches

**Design** — Preserve the current prompt search. Provide an explicit advanced mode with token suggestions and matching visual controls. Treat existing prompt URLs as literal text, including prompts containing colons.

| Example                             | Intended behavior                                            |
| ----------------------------------- | ------------------------------------------------------------ |
| `model:dreamshaper steps:>25`       | Match the model and a recorded pass with more than 25 steps. |
| `lora:"Film Grain" rating:>=4`      | Match the named LoRA and a four- or five-star rating.        |
| `seed:12345678901234567890`         | Match the exact seed string without numeric conversion.      |
| `width:>=1024 orientation:portrait` | Match indexed display dimensions after orientation handling. |
| `after:2026-01-01 favorite:true`    | Match favorites modified after the displayed date boundary.  |
| `filename:"castle" sunset`          | Match a filename substring and prompt text together.         |

- [x] Specify quoted strings, escaping, operators, date boundaries and timezone before implementing the parser. Show the interpreted date boundary in the UI and encode an unambiguous value in shared URLs.
- [x] Convert tokens into a typed filter object shared by visual filters and URL parsing. Keep free text in `q`. Reject malformed advanced expressions with a precise correction. Bound token counts and lengths.
- [x] Index missing searchable fields in the background. Store seeds as text, numeric values in typed columns and pass identity alongside pass settings. Require matching seed and steps on the same pass when combined. Never mix unrelated save branches.
- [x] Compile only known fields and operators to parameterized SQLite predicates. Escape literal filename wildcard characters. Handle missing metadata consistently and surface indexing progress.
- [x] Reuse predicates for results, counts and facet options. Keep the current facet's alternative choices available while applying other categories. Reset the cursor on any effective filter change.
- [x] Provide keyboard-accessible suggestions from the scoped facet API. Cancel outdated requests. Add explicit **Save search** and **Save as smart collection** actions using a common versioned rule format.
- [x] Store the folder, view and normalized filters with each saved search. Re-evaluate smart collections when opened. Do not freeze current result IDs. Offer edit, rename and delete actions. Explain missing folders or unsupported rules.
- [x] Keep optional search history browser-local, bounded and clearable. Avoid logging prompts or adding history entries for every keystroke.

**Acceptance** — Each example returns the expected fixture set through the URL and visual controls. Refresh, Back and Forward preserve filters. Verify a multi-page query with repeated facet values and tied modification times. A newly indexed match appears in a saved smart collection without editing its rule.

### C3 Model explorer

- [x] Add a sidebar **Models** destination scoped to the active folder. Show representative covers, model kind, name, version, distinct media count and most recent matching file modification time. Label this timestamp accurately because modification time may differ from generation time.
- [x] Prefer verified model/version identifiers and hashes. Keep conflicting hashes separate even when names match. Mark name-only matches as uncertain. Distinguish album-level associations from embedded generation evidence.
- [x] Aggregate model summaries by indexed identity in SQLite. Paginate with deterministic tie-breaking. Add filters for checkpoint, diffusion model and LoRA and a search by name or version.
- [x] Open a model to a filtered gallery with common LoRA pairings, sampling settings and available trigger words from trusted local metadata. Display sample sizes and omit unknown statistics.
- [x] Reuse existing model links and offline behavior. Ensure inspecting a model does not initiate fresh outbound calls per tile. Preserve the user's folder and filters on return.

**Acceptance** — Two versions with identical names and different hashes remain distinguishable. Repeated references to one model count a file once. Opening its gallery reproduces the displayed count for the same index snapshot. Missing sidecars and disabled network lookup still allow browsing.

### C4 Prompt library

- [x] Add **Save prompt** to generation details. Preview the fields to save and allow a title, notes and tags. Let the user choose among multiple prompts or passes without merging unrelated outputs.
- [x] Store a versioned snapshot of selected positive and negative prompts, model references, LoRA strengths, sampling parameters, exact seeds and a source reference. Keep subsequent note edits independent of source metadata.
- [x] Distinguish a linked reference from an explicitly saved workflow copy. Show availability before saving. Bound snapshot size and retain original workflow bytes separately from an API graph. Never describe a reconstructed graph as the original.
- [x] Provide a searchable prompt list, tag filters, reference thumbnails and **Open source**. If a source disappears or changes, show the saved text and a clear unavailable-source message.
- [x] Reuse A3 copy formatting. Offer **Copy prompt**, **Copy generation settings** and **Download workflow** when available. Include prompt snapshots and explicitly saved files in backup documentation.
- [x] Explain that saved entries are shared within the server library. Allow deletion of saved entries without changing media or other entries. Render prompts and notes as untrusted text.

**Acceptance** — Save a prompt containing Unicode, multiline text and a large seed. After replacing its source, confirm the saved text remains identical, an explicitly saved workflow downloads byte-for-byte and no replacement file is silently linked.

### C5 Review history and workflow shortcuts

- [x] Add optional **Recently viewed** for successfully opened previews. Scope it to the browser and library, deduplicate by item, cap at 50 references, resolve stale entries safely and include **Clear history**. Store no prompt text or thumbnails in history.
- [x] Add a keyboard help dialog and align visible tooltips with the bindings below. Use the focused tile or active preview as the target. Disable conflicting shortcuts in text fields, native controls, dialogs and during IME composition.
- [x] Support disabling single-character shortcuts. Preserve browser modifier shortcuts, native Space activation, video playback controls and existing preview arrows. Avoid firing repeated writes on key repeat.
- [x] Ensure every keyboard action has a visible touch equivalent and announces success or failure where appropriate.

| Proposed key | Action                           | Scope                                                      |
| ------------ | -------------------------------- | ---------------------------------------------------------- |
| F            | Toggle favorite                  | Active media                                               |
| C            | Pin or unpin for comparison      | Active image                                               |
| I            | Toggle details                   | Preview                                                    |
| Space        | Quick preview                    | Focused gallery tile when native activation does not apply |
| 1–5          | Set rating                       | Active media                                               |
| /            | Focus search                     | Gallery                                                    |
| Left / Right | Previous / next                  | Preview outside interactive controls                       |
| Escape       | Dismiss the topmost active layer | Fullscreen, dialog, then selection                         |

**Acceptance** — Typing a prompt containing every shortcut character performs no unintended action. A keyboard-only user can select, compare, favorite and return. Clearing history leaves favorites and saved prompts untouched.

## P2 Optional capabilities

Treat each item as a separate project. Start with a small feasibility test and record storage, latency, privacy and maintenance costs before committing to a particular dependency. Keep optional background work off the initial browse path.

### D1 Duplicate detection

- [x] Group potential exact duplicates by file size, then compute a content digest only for candidates. Skip unchanged versions and discard results if the file changes during hashing.
- [x] Evaluate a perceptual image hash for visually similar variants. Measure false matches on crops, resizes, recompression, color changes and unrelated compositions. Label exact matches and possible matches separately.
- [x] Add a review list with group size, dimensions and file sizes. Send candidates to Compare. Support dismissing false matches without changing files.
- [x] Limit concurrency, allow pause and resume, and expose progress and failure counts. Keep near-duplicate video detection outside the first implementation.

**Acceptance** — Byte-identical copies form an exact group. A recompressed image never appears as an exact copy solely because it looks similar. Dismissing a pair survives restart and all originals remain unchanged.

### D2 Visual similarity

- [x] Benchmark an optional local embedding model on a representative image set. Document model license, installation source, download size, memory use, index size and CPU-only performance before selecting it.
- [x] Require explicit opt-in. Run bounded, cancellable background indexing. Key vectors by library, file version, model version and preprocessing version. Offer an action to remove the derived index.
- [x] Add **Find similar** to preview. Exclude the source item. Apply folder and active filters before ranking candidates. Use a stable tie-breaker and a separate similarity order without changing ordinary Wall ordering.
- [x] Label partial coverage and unavailable results. Provide a way back to the source preview. Avoid transmitting originals, prompts or embeddings to a hosted service.

**Acceptance** — With the model installed, similar-image search works offline. A replaced image loses its old vector. A library with indexing disabled retains normal browsing behavior. Report retrieval quality and latency from the benchmark set.

### D3 Generation analytics

- [x] Build scoped SQLite aggregates for model frequency, common samplers, dimension ranges and activity by file modification date. Count distinct matching media and report the denominator.
- [x] Show metadata coverage and separate unknown values. Avoid presenting modification dates as confirmed generation timestamps or inferred album models as confirmed generation settings.
- [x] Make chart categories open matching gallery filters. Provide a keyboard-accessible table and useful empty states for incomplete indexing.
- [x] Check query plans on large libraries. Invalidate any cached totals after refresh, annotation changes or metadata backfill.

**Acceptance** — For a known fixture set, linked gallery totals match aggregates. Multiple LoRAs can contribute to multiple categories without inflating the overall media count. Empty libraries and partial indexes show useful explanations.

### D4 Local model inventory

- [x] Inspect the existing model sidecar support in `server/models.ts`. Scope discovery to `IMAGE_WALKER_MODELS`, exclude symlinks and never expose an arbitrary filesystem browser.
- [x] Match inventory entries by reliable hash or version identity before falling back to names. Show **Available**, **Possible match**, **Missing** or **Unknown** with the reason. An inaccessible model directory cannot establish that a model is missing.
- [x] Add an inventory section to model details with version, local availability and available trigger words. Indicate missing workflow dependencies only when the reference can be resolved confidently.
- [x] Bound header reads and optional hashing work. Cache by file version. Do not execute model files or download missing assets automatically.

**Acceptance** — Exercise matching hashes, same-name conflicts, renamed files, missing sidecars and an unavailable directory. Offline mode makes no external requests. A rescan updates the inventory without blocking gallery browsing.

### D5 ComfyUI handoff

- [x] Verify supported integration methods against the target ComfyUI version. Decide whether the browser or server connects and document the consequences for containers and remote browsers.
- [x] Keep integration disabled by default. Limit destinations to explicitly configured trusted endpoints. Define origin checks, timeout behavior and handling of credentials before enabling a connection.
- [x] Offer **Send to ComfyUI** only for supported data. Show the destination, payload type and any files that would leave Image Walker. Require an explicit action for each transfer.
- [x] Distinguish copying a prompt, importing an editable workflow and submitting an API graph. The initial integration must never queue a generation. If import is unsupported, offer the existing download action.
- [x] Handle unreachable targets, incompatible formats, large payloads and ambiguous responses. Do not automatically replay a transfer with unknown status.

**Acceptance** — Verify with a local test receiver that no request occurs before the user acts, only the intended payload is sent and no generation is queued. The normal workflow download remains usable with integration disabled or offline.

### D6 Multiple library roots

- [x] Preserve the single-root setup and existing URLs. Define stable root identifiers, default-root behavior, migration of annotations and how old bookmarks resolve before changing routes.
- [x] Add a server-configured library selector showing friendly names. If folder selection is introduced, list only server-approved folders. Keep container paths in **Folder info**.
- [x] Namespace media identities, cursors, previews, cache keys, search rules, pins and background jobs by root. Reject cross-root actions unless explicitly supported. Prevent overlapping roots from silently duplicating items.
- [x] Start with one active root. Prototype a unified view only after defining how scope, permissions, merged ordering and cursor tie-breaks work. Keep unavailable roots visible with retry guidance.
- [x] Test migration, removal and reattachment. Preserve authored data while a root is offline. Keep localhost binding. Any network access expansion requires a separate access-control design.

**Acceptance** — Two roots with the same relative filenames and timestamps remain independent. Switching roots never displays stale thumbnails, favorites or previews. Existing single-root bookmarks still resolve. A failed scan of one root cannot erase another root's index.

## Verification checks

Use this section for every milestone. Record the exact revision, fixtures, environment and actual outcome in the evidence link. Mark a check in the release record only after running it. For later releases, copy the record and reset its checkboxes.

### Automated checks

Run from the repository root with the checked-in lockfile and the Bun version specified by the project.

```sh
bun install --frozen-lockfile
bun run check
bun test
bun run build
```

Use `bun run dev` for browser testing at `127.0.0.1:5174` and `bun run start` after building to check the production server at `127.0.0.1:4180`. Use a temporary media root and separate writable data directory. Keep local environment files, generated fixtures, databases and caches out of Git.

| Area              | Coverage to add or extend                                                                                                                         |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared contracts  | Round-trip paths with spaces, Unicode, percent signs and repeated filters. Verify legacy URLs, invalid input and canonicalization.                |
| SQLite browse     | Compare expected paths, totals and facet counts across every page. Include tied timestamps, nested folders and multiple matching memberships.     |
| Annotation writes | Migration, idempotency, rollback, stale revisions, root switching, invalid origin, request limits, concurrent refresh and restart.                |
| Metadata          | Exact seed strings, multiple passes, repeated models, missing fields, unrelated save branches, changed file versions and original workflow bytes. |
| UI logic          | Selection ranges, pinned items, active preview identity, diff alignment, zoom bounds, disabled shortcuts and stale asynchronous responses.        |
| Media delivery    | Thumbnail cache reuse and invalidation, concurrent requests, video posters, original GET/HEAD and byte-range responses.                           |

### Reproducible fixture library

1. Create a temporary tree with media at the root, two sibling folders, a nested folder and an empty folder. Include duplicate filenames in different folders, non-ASCII names and a symlink pointing outside the root.
2. Populate one nested folder with more than two server pages. Give several items the same modification time across a page boundary. Record the expected Feed groups and Wall order before testing.
3. Include landscape and portrait images, a small image, an image with no metadata, a damaged file, a playable video and a video without generation metadata.
4. Add a pair with known prompt and parameter differences, a seed above the safe integer range, a workflow with multiple save branches, a repeated LoRA and a separate API graph. Keep expected metadata and export bytes for comparison.
5. Record original file hashes. After the initial scan, favorite a subset. In the temporary tree only, add, move, replace and remove files. Trigger **Refresh library** and compare state against the documented identity rules. Check hashes of all untouched files.
6. Repeat with another root containing identical relative paths and with external lookups disabled. Use a copy of the data directory for migration and restore tests.

### Browser and performance matrix

| Scenario                                      | Expected result                                                                                                                                        |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Fresh desktop and phone sessions, both themes | Folders opens first. Covers, counts, direct media and readable controls appear without setup prompts for a configured library.                         |
| Nested navigation                             | Breadcrumbs, parent action, Back, Forward, reload and copied URLs restore the correct folder, view and filters.                                        |
| Feed and Wall                                 | Scroll past two page boundaries. Feed keeps a continuous folder group. Wall stays newest first. No duplicates, gaps or skipped ties.                   |
| Selection and favorites                       | Touch, mouse and keyboard reach the same actions. Retry a failed write and confirm the count, state and focus recover.                                 |
| Preview and comparison                        | Open by keyboard, move with arrows, compare across folders, zoom, copy, close with Escape and resume at the previous tile.                             |
| Narrow layout                                 | Test 320 and 390 CSS pixels and landscape rotation. Details stack below media. Sticky controls leave the last result reachable.                        |
| Accessibility                                 | Visible focus in both themes, named controls, announced state changes, logical tab order, no color-only differences and usable controls at 200% zoom.  |
| Loading and failure                           | Slow details, offline lookup, interrupted pagination, empty filters, failed refresh and unavailable media each expose an appropriate next action.      |
| Performance                                   | Compare initial browse, next-page latency, request counts, peak memory and thumbnail cache size against the baseline on the same fixture and hardware. |

Capture cold and warm runs separately. Record time to first visible media, time to the next rendered page and peak memory while comparing large images. Inspect network traffic for unexpected full-size downloads or per-card details requests. Investigate regressions before marking a milestone Done. Establish numerical budgets only after recording a reproducible baseline.

### First release evidence record

Tested production revision `eae556f` with Bun 1.4.5 and headless Chromium on Linux. Mobile results use touch-enabled browser emulation. The temporary media tree and test databases are outside Git.

| Check                                   | Complete | Evidence or outstanding issue                                                                                                                                                                                                               |
| --------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Type checks, formatting and lint        | [x]      | `bun run check` passed.                                                                                                                                                                                                                     |
| Bun tests and production build          | [x]      | 23 tests passed and `bun run build` succeeded.                                                                                                                                                                                              |
| Desktop and mobile browser matrix       | [x]      | 1280, 390 and 320 px. Folders, nested Back, 136 Feed items across three pages and two groups, Wall, cross-folder pins, comparison and favorites.                                                                                            |
| Keyboard, focus, themes and zoom        | [x]      | Light and dark, Enter, Escape, comparison focus return, actual size, EXIF rotation, fullscreen, divider keys and video switching.                                                                                                           |
| Migration, restore and refresh fixtures | [x]      | Upgraded a SQLite backup from `983f1bd`. Opened a second restored copy with the previous build. Checked added, moved, deleted and replaced files in favorites tests. SHA-256 checksums of all 144 test media were unchanged after browsing. |
| Offline behavior and write validation   | [x]      | Civitai lookup disabled. Verified same-origin PUT through Vite and production, rejected foreign origin, stale batch rollback, retry after a simulated 409 and HTTP 206 video range response.                                                |
| Performance baseline and comparison     | [x]      | See measurements below.                                                                                                                                                                                                                     |
| Documentation and screenshots           | [x]      | [UI tour](ui-tour.md#9-inspect-and-compare-images) and [backup instructions](../README.md#favorites-and-backups).                                                                                                                           |

#### Local performance sample

First navigation and repeat navigation in a fresh browser context on each build, same 136-item Feed and viewport. Times are milliseconds from navigation until the first thumbnail had intrinsic dimensions, then from scrolling to the bottom until page two rendered. Server caches were not flushed. These single samples are smoke checks, not a statistical benchmark.

| Build   | First thumbnail | Repeat | Next page | Repeat |
| ------- | --------------- | ------ | --------- | ------ |
| 983f1bd | 76              | 27     | 67        | 29     |
| eae556f | 84              | 34     | 68        | 21     |

Neither page made per-card details requests. The JavaScript heap measured 3.26 MiB before comparison and 3.43 MiB sampled after loading two 4096×3072 JPEGs. This excludes decoded pixel buffers and GPU memory. Physical devices, non-Chromium browsers and sustained memory use still need coverage.

### P0 verification after B2

The production browser suite passed on `f0ffe01` at desktop and emulated mobile sizes. Checks included all first-release workflows, four-image review, before/after controls, slideshow pagination and pause, masonry resizing, settings persistence and scroll restoration. A 120-item favorites write with an injected second-batch failure retained the 20 unconfirmed selections. Retrying produced 120 matches. The final Bun suite includes 25 tests, covering failed migration recovery and favorites URL round trips.

### P1 and P2 verification

The production build passed the gallery regression checks in headless Chromium
at desktop and emulated phone widths. The combined suite ran with Civitai
lookup disabled. The Bun suite now has 33 passing tests, including smart
collection updates after indexing, exact workflow preservation, analytics
drill-down, duplicate dismissal, model inventory and root isolation.

- **Storage** uses the existing SQLite database for the default library. Each additional root has a separate database. Back up the full data directory before upgrading. Background metadata indexing repopulates derived fields.
- **Duplicate review** is opt-in. The test set included resizing, recompression, a color change, a center crop and an unrelated screenshot. The crop was missed by the perceptual hash.
- **Similarity** was tested with the supported local model and separately with no model configured. [Installation and benchmark results](../README.md#local-visual-search) include model size, CPU timing and memory. Scores are approximate.
- **ComfyUI** was tested with a local receiver for cancellation, payload, unsupported endpoints and uncertain responses. An installed ComfyUI instance was not available for a live import.
- **Library switching** was tested with two available libraries and one unavailable library. The cross-library preview is deliberately read-only and limited to the newest 60 results. Per-library navigation retains full pagination.

## Decision log

These are initial proposals to validate during implementation. Update the corresponding milestone and tracker if a decision changes.

| Decision              | Proposed default                                                                                                            | Revisit when                                                                  |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Ownership             | Favorites, tags, collections and saved prompts belong to the library. Preferences and optional history stay in the browser. | Before introducing multiple users or exposing the server beyond localhost.    |
| Media identity        | Match library, relative path and file revision. Retain unmatched annotations without automatic reassignment.                | A reliable move-detection or explicit relinking design is available.          |
| Data durability       | Keep authored records independent from rebuildable scan rows and include them in backups.                                   | Before the A2 migration, confirm database placement and cleanup instructions. |
| Comparison scope      | Two still images first, then up to four. Pins last for the tab's current app session.                                       | A4 usability and memory measurements are available.                           |
| Search compatibility  | Preserve literal prompt search. Advanced parsing is explicit.                                                               | C2 grammar and URL round-trip tests are ready.                                |
| Optional processing   | Local, opt-in and bounded. Preserve gallery responsiveness.                                                                 | Before adding any model dependency or background worker.                      |
| External integrations | Explicit, configured handoff only. No automatic execution.                                                                  | D5 has a tested integration contract and documented trust boundaries.         |
