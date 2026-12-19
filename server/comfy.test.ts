import { test, expect } from "bun:test";
import {
  comfyInstalledModels,
  comfyStatus,
  comfyViewMetadata,
  destination,
  transfer,
} from "./comfy";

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

test("reads standard ComfyUI system stats, model lists and safetensors metadata", async () => {
  const receiver = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      const url = new URL(req.url);
      if (url.pathname === "/system_stats") {
        return Response.json({
          system: { comfyui_version: "0.48.0" },
          devices: [
            {
              name: "cuda:0 NVIDIA GeForce RTX 4080 : cudaMallocAsync",
              vram_total: 17179869184,
              vram_free: 15032385536,
            },
          ],
        });
      }
      if (url.pathname === "/models") {
        return Response.json(["checkpoints", "loras"]);
      }
      if (url.pathname === "/models/checkpoints") {
        return Response.json(["base.safetensors"]);
      }
      if (url.pathname === "/models/loras") {
        return Response.json(["krea2\\cinematic.safetensors"]);
      }
      if (url.pathname === "/view_metadata/loras") {
        return Response.json({
          "modelspec.architecture": "krea2/lora",
          ss_network_dim: "32",
          ss_network_alpha: "32",
          ss_tag_frequency: '{"1":{"portrait":15}}',
        });
      }
      return new Response("not found", { status: 404 });
    },
  });
  try {
    const origin = receiver.url.origin;
    const status = await comfyStatus(origin, true);
    expect(status).toEqual({
      configured: true,
      online: true,
      url: origin,
      version: "0.48.0",
      devices: [
        {
          name: "NVIDIA GeForce RTX 4080",
          vramTotal: 17179869184,
          vramFree: 15032385536,
        },
      ],
    });

    const installed = await comfyInstalledModels(origin, true);
    expect(installed?.get("checkpoints")).toEqual(["base.safetensors"]);
    expect(installed?.get("loras")).toEqual(["krea2/cinematic.safetensors"]);

    const meta = await comfyViewMetadata("loras", "krea2/cinematic.safetensors", origin);
    expect(meta).toMatchObject({
      source: "comfy",
      architecture: "krea2/lora",
      rank: "32",
      alpha: "32",
      topTags: [{ tag: "portrait", count: 15 }],
    });
  } finally {
    receiver.stop(true);
  }
});

test("overlapping forced refreshes share work only for the same ComfyUI server", async () => {
  const calls: string[] = [];
  function start(label: string) {
    return Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const path = new URL(request.url).pathname;
        calls.push(label + path);
        if (path === "/system_stats") return Response.json({ system: { comfyui_version: label } });
        if (path === "/models") return Response.json(["loras"]);
        return Response.json([label + ".safetensors"]);
      },
    });
  }
  const a = start("a"),
    b = start("b");
  try {
    const results = await Promise.all(
      [a, a, b].map(async (server) => {
        const [status, models] = await Promise.all([
          comfyStatus(server.url.origin, true),
          comfyInstalledModels(server.url.origin, true),
        ]);
        return [status.version, models?.get("loras")];
      }),
    );
    expect(results).toEqual([
      ["a", ["a.safetensors"]],
      ["a", ["a.safetensors"]],
      ["b", ["b.safetensors"]],
    ]);
    expect(calls).toHaveLength(6);
  } finally {
    a.stop(true);
    b.stop(true);
  }
});
