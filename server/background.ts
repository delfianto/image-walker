// Each task owns its SQLite connection. Only the small request and result
// cross the worker boundary, never the directory inventory or fingerprint set.
export function background<T>(module: URL, request: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(module.href);
    worker.onmessage = ({ data }: MessageEvent<{ result: T } | { error: string }>) => {
      worker.terminate();
      if ("error" in data) reject(new Error(data.error));
      else resolve(data.result);
    };
    worker.onerror = (event) => {
      worker.terminate();
      reject(new Error(event.message || "Background task failed."));
    };
    worker.postMessage(request);
  });
}

export function handleTask<T>(run: (request: T) => unknown) {
  self.onmessage = async ({ data }: MessageEvent<T>) => {
    try {
      self.postMessage({ result: await run(data) });
    } catch (error) {
      self.postMessage({ error: String(error) });
    }
  };
}
