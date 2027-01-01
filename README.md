![Slidebox — Self-Hosted Media Gallery](docs/banner.jpg)

# Slidebox

A self-hosted gallery for local AI-generated images and videos, designed as a
companion to **ComfyUI**. Browse your output folders read-only, inspect
embedded generation metadata and workflows, compare renders side by side, and
send editable workflows back to ComfyUI.

![DreamShaper reference collection in folder view](docs/screenshots/dreamshaper.jpg)

Open a folder to see its contents, switch to **Feed** to scroll by folder, or use
**Wall** for a continuous media grid. Select any image or video to inspect its
prompt, negative prompt, seed, sampling settings, models, and embedded ComfyUI
workflow or API graph when available. Model rows show versions and hashes,
cross-reference local ComfyUI model folders and sidecars, link to Civitai when
a model can be identified, and include a **Raw data** view for the complete
metadata response. **Search prompts**, **Filters**, favorites, tags,
collections, and side-by-side comparison (two to four pinned renders) help sort
through large output libraries, with optional offline visual similarity search.

[Take the illustrated UI tour](docs/ui-tour.md) for the browsing modes, filters,
image details, and the mobile layout.

## Run locally

Use Bun 1.5.0 and Node 26.15.1 to match CI. Install FFmpeg
with `ffmpeg` and `ffprobe` on the server for video thumbnails and metadata.

```sh
bun install --frozen-lockfile
cp .env.example .env
bun run dev
```

Set `SLIDEBOX_LIBRARY` in `.env` to the server folder you want to browse.
To add media, copy it into that folder or one of its subfolders. Open
`http://127.0.0.1:5174` for development, or run `bun run build` followed by
`bun run start` for the production build on port 4180.

Local model sidecars are read from `SLIDEBOX_MODELS`, which defaults to the
`models` folder next to `SLIDEBOX_LIBRARY`. Set
`SLIDEBOX_CIVITAI_LOOKUP=0` to disable outbound Civitai lookups. Civitai
gallery downloads with a folder-level `metadata.json` are linked from that
manifest even when the images have no embedded model name.

The app uses Vue, Tailwind CSS, daisyUI, and Vite+. Native TypeScript 7.1
checks Vue templates through `@vue/content-mapper`. Bun serves the library API
and the production build. SQLite stores the directory and file
index in `SLIDEBOX_DATA` alongside a generated thumbnail cache. Originals
are read-only. The index refreshes on the next browse request after one minute.
Generation metadata is indexed in the background. Unchanged images reuse
their indexed metadata, and changed or removed files invalidate their records.
Thumbnails are generated on demand and keyed by file version. Video tiles show
a cached frame from the clip. The preview plays the original in browsers that
support its codecs. Video details include duration, frame rate, resolution,
and codecs, plus searchable generation metadata when the exporter embedded it.

The first pass supports a single configured library and binds to localhost by
default. It is intended for local use while the application takes shape.

## Container image

The runtime — Alpine, a trimmed FFmpeg build, and Bun — is published as a
separate base image, so application changes only rebuild the small frontend and
dependency layers:

```sh
docker build -f docker/base.Dockerfile -t slidebox-base:local .
docker build --build-arg BASE_IMAGE=slidebox-base:local -t slidebox:local .
mkdir -p data && chown 1000:1000 data
docker run --rm -p 4180:4180 \
  -v "$PWD/media:/media:ro" \
  -v "$PWD/data:/data" \
  slidebox:local
```

Point `/media` at a folder of images and videos and keep `/data` writable by
uid 1000. Without `--build-arg`, the app builds from the published
`ghcr.io/delfianto/slidebox-base:latest` image. CI builds and publishes
both images when a `v*` release tag is pushed, after the checks pass.

## Favorites and backups

Favorites are shared by everyone using the same library. They are stored in
`SLIDEBOX_DATA/library.sqlite`. Stop Slidebox before upgrading and copy
the entire data directory to a separate backup. To restore, stop the server,
keep a copy of the current directory, restore the backup at the configured
data path and restart with the matching application version and media root.
Only the `thumbnails` subdirectory is disposable. Back up original media separately.

Favorites refer to a specific path and file revision under the configured
root. Moving, replacing or changing a file can hide its old favorite. Old
records are retained, and new files never inherit favorites by name alone.

Use the selection circle to favorite a group or compare two to four images. Pin images
in the preview to compare across folders. Zoom, pan and copy generation
settings without leaving the preview. [See the viewing and comparison controls](docs/ui-tour.md#9-inspect-and-compare-images).

The same database backup includes ratings, tags, collections, saved searches,
prompt snapshots and explicitly saved workflow copies. All are shared by
clients of this library. Treat backups as private media data.

## Local visual search

Similarity is off by default. Download the [SqueezeNet 1.1 opset 7 model](https://media.githubusercontent.com/media/onnx/models/main/validated/vision/classification/squeezenet/model/squeezenet1.1-7.onnx)
from the [Apache 2.0 ONNX Model Zoo entry](https://github.com/onnx/models/tree/main/validated/vision/classification/squeezenet).
Set `SLIDEBOX_SQUEEZENET` to the local path and restart. For Docker,
mount the file read-only. The server checks the 4,956,208-byte model against
SHA-256 `1eeff551a67ae8d565ca33b572fc4b66e3ef357b0eb2863bb9ff47a918cc4088`.
It never downloads weights or sends media for inference.

In a preview choose **Find similar**, then **Index images**. Pause, resume or
remove the derived index from this panel. One CPU worker uses ONNX Runtime Web
with local WASM and a 224-pixel center crop. Ranking compares normalized
1,000-dimensional classification outputs by cosine similarity. Scores are
relative, not probabilities. Each vector uses 4,000 bytes plus database overhead.
Changing the supported model or preprocessing requires a fresh index.

A local Linux smoke test on 15 gallery screenshots and variants took about
0.51 seconds including worker startup and polling. The server process peaked
at about 299 MiB RSS. Two exact copies ranked first, followed by recompression
and resizing. A related gallery screenshot outranked a center crop. This small
sample does not measure general retrieval quality. Only the 24 highest-scoring
matches in the active scope are shown.

## Optional ComfyUI handoff

Set `SLIDEBOX_COMFYUI` to a trusted ComfyUI HTTP(S) origin reachable
from the Slidebox **server**. For example, use `http://127.0.0.1:8188`
only when the service is reachable on that loopback interface. In Docker,
use an appropriate private service address. Omit the setting to disable it.
No credentials, path prefixes, redirects or automatic retries are supported.

For editable workflows, **Send to ComfyUI** asks before transferring the
original workflow JSON, including embedded node inputs, prompts and paths.
It saves a new uniquely named file via ComfyUI's
[user data endpoint](https://github.com/Comfy-Org/ComfyUI/blob/master/app/user_manager.py)
with overwriting disabled. It does not queue a generation. No source image
or separate API graph is attached. The limit is 4 MiB with an eight-second
timeout. If the outcome is unclear, check the destination before retrying.
Use the original workflow download when this endpoint is unsupported.

## Multiple libraries

`SLIDEBOX_LIBRARY` stays the default library. Existing bookmarks and
`SLIDEBOX_DATA/library.sqlite` still point to it. To add another root,
set these optional variables and restart the server.

```sh
SLIDEBOX_LIBRARY_NAME=Studio
SLIDEBOX_LIBRARIES='[{"key":"archive","name":"Archive","path":"/mnt/archive"}]'
```

Additional keys start with a lowercase letter and contain up to 48 lowercase
letters, digits, underscores or hyphens. The key `main` is reserved. Use
distinct names, stable keys and non-overlapping absolute paths outside the
data directory. Mount additional media read-only when using a container.
Removing an entry leaves its database and thumbnails under
`SLIDEBOX_DATA/libraries/<key>`. Restore the same key and path to recover
its annotations. Back up the entire data directory, including those folders.

The sidebar switches libraries with a new page load. An additional library
uses `?root=archive` in URLs. **Search all** is a read-only preview of up to
60 matches across available roots, sorted by modification time descending,
then library key and path. It supports prompt search and links to the
containing folders. Each library's main gallery retains its own pagination,
favorites, pins and filters. All configured libraries are visible to every
client. The selector is not an access control. Keep the server local.
