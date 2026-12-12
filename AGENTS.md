# Image Walker

Image Walker is a self-hosted gallery for images and videos on disk. Its main job
is to get people from opening the app to seeing their media. The current app
serves one configured library and binds to localhost by default.

## Product and UX

- Open the library in **Folders** on a fresh visit. Show folder cards with covers
  and counts, plus any media in the current folder. A configured library should
  be browsable immediately.
- **Feed** shows images and videos in the current folder and its descendants,
  grouped by folder, with automatic pagination. **Wall** uses the same scope
  and shows a continuous media grid ordered newest first. Switching views
  keeps the current folder. Preserve shareable folder URLs, breadcrumbs,
  and browser Back/Forward behavior. Keep view controls in the sidebar.
- Search and filters span the current folder and its descendants. Apply them
  in SQLite before counting and paginating results. Match any selected value
  within a category and combine different categories. Keep filters in the URL.
- Use plain, action-specific labels. **Folder info** shows the server location and
  explains how to add media. **Refresh library** requests a new scan. Loading,
  empty, and error states should each say what happened and what the person can
  do next.
- If folder selection is added, let people browse folders available to the
  server. Keep container paths and setup details out of everyday navigation.
- Prioritize the media over interface chrome. Use the paired light and dark
  daisyUI themes and shared color tokens in `src/style.css`. Reuse the gallery
  cards and controls, and keep visible keyboard focus, accessible names for
  icon buttons, and working layouts on narrow screens.
- Keep the image prominent in the preview. Show the prompt, models, and workflow
  first. Use disclosures for negative prompts, sampling passes, and extra
  parameters. Stack details below the image on narrow screens.

## Code map and toolchain

| Area                 | Files and responsibilities                                                                                                                                  |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend             | `src/App.vue` handles folder navigation, view state, pagination, and library controls. `src/components/` contains media cards and the full-size preview.    |
| Shared API contracts | `shared/library.ts` defines folders, media, page responses, and media URL construction. Update both sides when changing an API contract.                    |
| Bun HTTP server      | `server/index.ts` serves `/api/library`, thumbnails, originals, and the production build. Preserve video byte-range responses when changing media delivery. |
| Library              | `server/library.ts` scans the configured root, updates the SQLite index, rolls up descendant counts and covers, and generates thumbnails with Sharp.        |
| Development          | `server/dev.ts` runs the Bun API and Vite+ together. `vite.config.ts` configures Vue, Tailwind, and the API proxy.                                          |

Use Bun and the checked-in `bun.lock`. Use Vue 3 Composition API with
`<script setup lang="ts">`, strict TypeScript 7, Tailwind CSS, daisyUI, and Vite+.
`package.json` is the source of truth for versions. Vue type checking uses the
TypeScript 7 content mapper configured in `tsconfig.json`; keep that integration
working when upgrading the toolchain.

## Storage and API invariants

- `IMAGE_WALKER_LIBRARY` identifies the server-side media root. Treat originals
  as read-only. `IMAGE_WALKER_DATA` holds the SQLite index and thumbnail cache
  in a separate writable directory. Keep both locations configurable.
- Use relative library paths in browse and media requests. Resolve and validate
  requested originals within the configured root, and keep the scanner from
  following symlinks. Bind locally for development. Any network exposure needs
  an access-control design because the current server has no authentication.
- Update each index snapshot transactionally. Refresh must pick up additions,
  moves, and deletions while keeping pagination ordered by folder, modification
  time, and path in Feed, and by modification time and path in Wall. Keep concurrent scans and duplicate thumbnail
  requests coalesced.
- Read generation metadata in `server/metadata.ts` and normalize it in
  `server/generation.ts`. Backfill search fields and facets in
  `server/generation-index.ts`. Keep detailed previews and downloads on demand
  and preserve the original workflow export. Video probing and poster extraction
  use bounded FFmpeg subprocesses in `server/video.ts`.
- Invalidate metadata when the file version changes. Bump the parser version
  when normalization changes the persisted fields. Preserve exact seed strings
  and avoid attributing unrelated save branches to the selected image.
- Generate thumbnails on demand. Cache keys incorporate the source file version
  and rendition settings. Bound thumbnail work and cache growth so opening a
  large folder stays responsive.

## Develop and verify

```sh
bun install --frozen-lockfile
bun run dev
bun run check
bun test
bun run build
```

Use `.env.example` to create a local `.env`. The Vite+ frontend listens on
`127.0.0.1:5174` and proxies to Bun on `127.0.0.1:4312`. After a production build,
`bun run start` serves the UI and API on `127.0.0.1:4180` by default.
`bun run format` applies the Vite+ formatter.

For gallery changes, check a fresh browser session on desktop and mobile.
Verify that Folders opens by default, nested folders and Back work, Feed loads
past its first page without losing folder groups, and previews open and close
with the keyboard. For ingestion or cache changes, use a temporary media tree
to verify that a refresh detects added, replaced, and removed files. Keep local
environment files, media, databases, thumbnail caches, and build output out of Git.
