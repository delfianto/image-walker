import { test, expect } from "bun:test";
import { destination, transfer } from "./comfy";

test("workflow handoff sends the exact JSON once and never submits a graph", async () => {
  const requests: { path: string; body: string }[] = [];
  const receiver = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      requests.push({ path: url.pathname + url.search, body: await req.text() });
      if (requests.length === 2) return new Response("unsupported", { status: 404 });
      if (requests.length === 3) return new Response("ambiguous");
      return Response.json(decodeURIComponent(url.pathname.slice("/userdata/".length)));
    },
  });
  try {
    const url = receiver.url.origin;
    expect(destination("")).toBeNull();
    expect(destination("https://user:secret@localhost/")).toBeNull();
    expect(destination(url + "/prompt")).toBeNull();
    expect(destination(url)).toBe(url);
    expect(requests).toHaveLength(0);
    await expect(transfer('{"1":{"inputs":{}}}', url)).rejects.toThrow();
    const raw = '{ "nodes": [{"id":1}], "links": [] }\n';
    const { name } = await transfer(raw, url);
    expect(requests).toEqual([
      { path: "/userdata/" + encodeURIComponent(name) + "?overwrite=false", body: raw },
    ]);
    await expect(transfer(raw, url)).rejects.toThrow("does not support");
    await expect(transfer(raw, url)).rejects.toThrow("unconfirmed");
    expect(requests).toHaveLength(3);
  } finally {
    receiver.stop(true);
  }
});
