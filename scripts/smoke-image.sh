#!/usr/bin/env bash
set -euo pipefail

image="${1:-image-walker:ci}"
fixture="$(mktemp -d)"
container=
cleanup() {
  if [[ -n "$container" ]]; then
    docker rm -f "$container" >/dev/null 2>&1 || true
  fi
  rm -rf "$fixture"
}
trap cleanup EXIT

# Docker may map the app's UID to a host subuid, so the synthetic fixtures
# need directory traversal and read permissions for that user.
mkdir "$fixture/Demo album"
chmod 755 "$fixture" "$fixture/Demo album"
docker run --rm --network none --entrypoint ffmpeg "$image" \
  -hide_banner -loglevel error -f lavfi -i 'color=c=blue:s=64x48:d=1' \
  -frames:v 1 -c:v png -f image2pipe pipe:1 > "$fixture/Demo album/still.png"
docker run --rm --network none --entrypoint ffmpeg "$image" \
  -hide_banner -loglevel error -f lavfi -i 'color=c=blue:s=64x48:r=12:d=1' \
  -c:v mpeg4 -metadata 'comment={"prompt":"Docker media smoke test"}' \
  -movflags +frag_keyframe+empty_moov -f mp4 pipe:1 > "$fixture/Demo album/clip.mp4"
chmod 644 "$fixture/Demo album/"*

container="$(docker run -d --network none --read-only \
  --tmpfs /data:rw,uid=1000,gid=1000,mode=0750,size=64m \
  --mount "type=bind,source=$fixture,target=/media,readonly" "$image")"

if ! docker exec -i "$container" bun - <<'EOF_JS'
import assert from "node:assert/strict";

const base = "http://127.0.0.1:4180";
const get = (path, options) => fetch(base + path, { signal: AbortSignal.timeout(12000), ...options });

assert.notEqual(process.getuid(), 0);
let app;
for (let attempt = 0; attempt < 40; attempt++) {
  app = await get("/folders/Demo%20album").catch(() => null);
  if (app?.ok) break;
  await Bun.sleep(250);
}
assert.ok(app?.ok, "Folder URL did not return the app");
assert.match(await app.text(), /<title>Image Walker<\/title>/);

const folder = encodeURIComponent("Demo album");
const response = await get(`/api/library?path=${folder}`);
assert.equal(response.status, 200);
const listing = await response.json();
assert.equal(listing.total, 2);

for (const name of ["still.png", "clip.mp4"]) {
  const path = encodeURIComponent("Demo album/" + name);
  const thumbnail = await get(`/api/thumbnail?path=${path}`);
  assert.equal(thumbnail.status, 200, name + " thumbnail");
  assert.equal(thumbnail.headers.get("content-type"), "image/webp");
  assert.ok((await thumbnail.arrayBuffer()).byteLength > 12);
}

const video = encodeURIComponent("Demo album/clip.mp4");
const details = await get(`/api/details?path=${video}`);
assert.equal(details.status, 200);
const metadata = await details.json();
assert.equal(metadata.frameRate, 12);
assert.ok(metadata.duration > 0);
assert.equal(metadata.generation.positive[0], "Docker media smoke test");

const range = await get(`/api/original?path=${video}`, { headers: { Range: "bytes=0-15" } });
assert.equal(range.status, 206);
assert.equal((await range.arrayBuffer()).byteLength, 16);

for (let attempt = 0; attempt < 40; attempt++) {
  const result = await get("/api/library?type=video&q=smoke");
  if ((await result.json()).total === 1) {
    console.log("Runtime checks passed");
    process.exit(0);
  }
  await Bun.sleep(250);
}
throw new Error("Video metadata did not reach the search index");
EOF_JS
then
  docker logs "$container"
  exit 1
fi
