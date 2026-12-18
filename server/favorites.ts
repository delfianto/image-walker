import type { FavoriteChange } from "../shared/library";
import { LibraryError } from "./library";

export async function readJson(request: Request): Promise<unknown> {
  const invalid = new LibraryError("Invalid favorites request.", 400);
  const tooLarge = new LibraryError("Request too large.", 413);
  if (request.headers.get("origin") !== new URL(request.url).origin)
    throw new LibraryError("Use the gallery's own address to make changes.", 403);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json" || !request.body)
    throw invalid;
  const limit = 512 * 1024;
  if (Number(request.headers.get("content-length")) > limit) throw tooLarge;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body) {
    size += chunk.byteLength;
    if (size > limit) throw tooLarge;
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    throw invalid;
  }
}
export async function readFavoriteChange(request: Request): Promise<FavoriteChange> {
  const change = (await readJson(request)) as FavoriteChange;
  const invalid = new LibraryError("Invalid favorites request.", 400);
  const tooLarge = new LibraryError("Select at most 100 items per request.", 413);
  if (
    !change ||
    typeof change.libraryId !== "string" ||
    typeof change.favorite !== "boolean" ||
    !Array.isArray(change.items) ||
    !change.items.length
  )
    throw invalid;
  if (change.items.length > 100) throw tooLarge;
  const paths = new Set<string>();
  for (const item of change.items) {
    if (
      typeof item?.path !== "string" ||
      typeof item.revision !== "string" ||
      paths.has(item.path) ||
      item.path
        .split("/")
        .some((part) => !part || part === ".." || part === "." || part.includes("\0"))
    )
      throw invalid;
    paths.add(item.path);
  }
  return change;
}
