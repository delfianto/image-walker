// Run inference outside Bun's HTTP event loop. Only the configured local model is used.
import * as ort from "onnxruntime-web";
import sharp from "sharp";
ort.env.wasm.numThreads = 1;
let session: ort.InferenceSession | undefined;
const area = 224 * 224;
self.onmessage = async ({ data: file }: MessageEvent<string>) => {
  try {
    session ??= await ort.InferenceSession.create(
      await Bun.file(process.env.IMAGE_WALKER_SQUEEZENET!).bytes(),
      { executionProviders: ["wasm"] },
    );
    const pixels = await sharp(file)
      .rotate()
      .resize(224, 224, { fit: "cover" })
      .toColourspace("srgb")
      .removeAlpha()
      .raw()
      .toBuffer();
    const input = new Float32Array(area * 3);
    for (let c = 0; c < 3; c++) {
      const mean = [0.485, 0.456, 0.406][c],
        sd = [0.229, 0.224, 0.225][c];
      for (let i = 0; i < area; i++) input[c * area + i] = (pixels[3 * i + c] / 255 - mean) / sd;
    }
    const results = await session.run({
      [session.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, 224, 224]),
    });
    const vector = results[session.outputNames[0]].data as Float32Array;
    const norm = Math.hypot(...vector);
    if (!norm || !Number.isFinite(norm)) throw new Error();
    self.postMessage(vector.map((v) => v / norm));
  } catch {
    self.postMessage(null);
  }
};
self.postMessage("ready");
