import { LibraryError } from "./library";

export function destination(config = process.env.IMAGE_WALKER_COMFYUI) {
  if (!config) return null;
  try {
    const url = new URL(config);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    )
      return null;
    return url.origin;
  } catch {
    return null;
  }
}
export async function transfer(raw: string, target: string) {
  if (Buffer.byteLength(raw) > 4 * 1024 * 1024)
    throw new LibraryError("Workflow exceeds 4 MiB. Download it instead.", 413);
  let workflow;
  try {
    workflow = JSON.parse(raw);
  } catch {
    workflow = null;
  }
  if (!Array.isArray(workflow?.nodes))
    throw new LibraryError("Only an editable workflow can be transferred.", 400);
  const name = "workflows/image-walker-" + crypto.randomUUID() + ".json";
  const endpoint = new URL("/userdata/" + encodeURIComponent(name) + "?overwrite=false", target);
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers: { "Content-Type": "application/json" },
      body: raw,
    });
    if (response.status === 404 || response.status === 405)
      throw new LibraryError(
        "This ComfyUI server does not support import. Download the workflow instead.",
        502,
      );
    const file = await response.json();
    if (!response.ok || typeof file !== "string" || file.replaceAll("\\", "/") !== name)
      throw new Error();
    return { name };
  } catch (e) {
    if (e instanceof LibraryError) throw e;
    throw new LibraryError(
      "Transfer unconfirmed. Check ComfyUI workflows before trying again.",
      502,
    );
  }
}
