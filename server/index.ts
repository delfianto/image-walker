import { destination } from "./comfy";
import { readJson, readFavoriteChange } from "./favorites";
import { isFolderRoute } from "../shared/gallery-route";
import { facetKinds, readLibraryView, readMediaFilters } from "../shared/library";
import { resolve } from "node:path";
import { resolveCivitaiHashes } from "./civitai";
import { registry } from "./roots";
import { LibraryError } from "./library";
import { mediaInspection } from "./metadata";
import { videoCapabilities } from "./video";

const libraries = await registry(
  process.env.IMAGE_WALKER_LIBRARY,
  resolve(process.env.IMAGE_WALKER_DATA ?? ".data"),
  process.env.IMAGE_WALKER_LIBRARIES,
  process.env.IMAGE_WALKER_LIBRARY_NAME,
);
const dist = resolve(import.meta.dir, "../dist");
const cache = { "Cache-Control": "private, max-age=3600" };

function fileResponse(request: Request, path: string, allowRange = false) {
  const file = Bun.file(path);
  const headers = new Headers(cache);
  headers.set("Content-Type", file.type || "application/octet-stream");
  headers.set("Content-Length", String(file.size));
  headers.set("X-Content-Type-Options", "nosniff");
  if (allowRange) {
    headers.set("Accept-Ranges", "bytes");
    const range = request.headers.get("Range");
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      const start = match?.[1] ? Number(match[1]) : Math.max(0, file.size - Number(match?.[2]));
      const end =
        match?.[1] && match[2] ? Math.min(Number(match[2]), file.size - 1) : file.size - 1;
      if (!match || start > end || (!match[1] && !match[2])) {
        headers.set("Content-Range", `bytes */${file.size}`);
        headers.delete("Content-Length");
        return new Response(null, { status: 416, headers });
      }
      headers.set("Content-Length", String(end - start + 1));
      headers.set("Content-Range", `bytes ${start}-${end}/${file.size}`);
      return new Response(request.method === "HEAD" ? null : file.slice(start, end + 1), {
        status: 206,
        headers,
      });
    }
  }
  return new Response(request.method === "HEAD" ? null : file, { headers });
}

const server = Bun.serve({
  hostname: process.env.HOST ?? "127.0.0.1",
  port: Number(process.env.PORT ?? 4180),
  async fetch(request) {
    const { pathname, searchParams } = new URL(request.url);
    try {
      if (pathname === "/api/roots" && (request.method === "GET" || request.method === "HEAD"))
        return Response.json(libraries.roots);
      const library = await libraries.get(
        pathname.startsWith("/api/") ? (searchParams.get("root") ?? "main") : "main",
      );
      if (pathname === "/api/workspace" && request.method === "POST")
        return Response.json(await library.workspace(await readJson(request)));
      if (pathname === "/api/favorites") {
        if (request.method !== "PUT")
          return new Response(null, { status: 405, headers: { Allow: "PUT" } });
        return Response.json(await library.setFavorites(await readFavoriteChange(request)));
      }
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
      }
      const path = searchParams.get("path") ?? "";
      switch (pathname) {
        case "/api/revisions":
          return Response.json(await library.revisions(searchParams.getAll("path")));
        case "/api/library":
          return Response.json(
            await library.browse(
              path,
              readLibraryView(searchParams.get("view")),
              searchParams.get("cursor"),
              searchParams.get("refresh") === "1",
              readMediaFilters(searchParams),
            ),
          );
        case "/api/generation-index":
          return Response.json(await library.indexStatus());
        case "/api/civitai":
          return Response.json(await resolveCivitaiHashes(searchParams.getAll("hash")), {
            headers: { "Cache-Control": "private, max-age=3600" },
          });
        case "/api/facets": {
          const kind = facetKinds.find((kind) => kind === searchParams.get("kind"));
          if (!kind) throw new LibraryError("This filter is not available.", 400);
          const search = (searchParams.get("contains") ?? "").trim().slice(0, 240);
          return Response.json(
            await library.facets(path, kind, search, readMediaFilters(searchParams)),
          );
        }
        case "/api/thumbnail":
          return fileResponse(
            request,
            await library.thumbnail(path, Number(searchParams.get("size") ?? 480)),
          );
        case "/api/model-preview": {
          const folder = (searchParams.get("folder") ?? "").trim();
          const file = (searchParams.get("file") ?? "").trim();
          if (!folder || !file) throw new LibraryError("Missing model preview target.", 400);
          const preview = await library.modelPreview(folder, file);
          if ("file" in preview) return fileResponse(request, preview.file);
          return new Response(request.method === "HEAD" ? null : preview.bytes, {
            headers: {
              "Content-Type": preview.contentType,
              "Content-Length": String(preview.bytes.byteLength),
              "Cache-Control": "private, max-age=900",
              "X-Content-Type-Options": "nosniff",
            },
          });
        }
        case "/api/original": {
          const { file, item } = await library.original(path);
          return fileResponse(request, file, item.kind === "video");
        }
        case "/api/details":
        case "/api/workflow":
        case "/api/api-graph": {
          const { file, item } = await library.original(path);
          if (item.kind === "video" && !videoCapabilities.probe) {
            throw new LibraryError("Video details require ffprobe on the server.", 503);
          }
          const inspection = await mediaInspection(file, item.name, item.kind).catch(() => {
            throw new LibraryError("The file metadata could not be read.", 422);
          });
          if (pathname === "/api/details") {
            return Response.json(
              {
                ...inspection.details,
                comfy: inspection.details.generation?.workflow ? destination() : null,
              },
              { headers: { "Cache-Control": "no-cache" } },
            );
          }
          const workflow = pathname === "/api/workflow";
          const metadata = inspection.details.generation;
          const raw =
            workflow && metadata?.workflow
              ? inspection.embedded.workflow
              : !workflow && metadata?.apiGraph
                ? inspection.embedded.prompt
                : null;
          if (!raw) throw new LibraryError("This file does not contain that workflow export.", 404);
          const filename =
            item.name.replace(/\.[^.]+$/, "") + (workflow ? "-workflow.json" : "-api.json");
          const encoded = encodeURIComponent(filename).replace(
            /['()*]/g,
            (c) => "%" + c.charCodeAt(0).toString(16),
          );
          return new Response(request.method === "HEAD" ? null : raw, {
            headers: {
              "Content-Type": "application/json",
              "Content-Disposition": `attachment; filename*=UTF-8''${encoded}`,
              "X-Content-Type-Options": "nosniff",
            },
          });
        }
        default: {
          const appPage = pathname === "/" || isFolderRoute(pathname);
          if (!appPage && !/^\/assets\/[a-zA-Z0-9_.-]+$/.test(pathname)) {
            return new Response(null, { status: 404 });
          }
          const file = Bun.file(appPage ? `${dist}/index.html` : `${dist}${pathname}`);
          if (!(await file.exists())) return new Response(null, { status: 404 });
          return new Response(request.method === "HEAD" ? null : file, {
            headers: {
              "Content-Type": file.type,
              "Cache-Control": appPage ? "no-cache" : "public, max-age=31536000, immutable",
            },
          });
        }
      }
    } catch (error) {
      if (error instanceof LibraryError)
        return Response.json({ message: error.message }, { status: error.status });
      console.error(error);
      return Response.json(
        { message: "Image Walker could not read the library." },
        { status: 500 },
      );
    }
  },
});
console.log(`Image Walker listening at ${server.url}`);
