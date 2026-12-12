import { extname } from "node:path";

const formats = new Map([
  [".mp4", "mov"],
  [".m4v", "mov"],
  [".mov", "mov"],
  [".webm", "matroska"],
]);
const maxVideoJobs = 3;
const active = new Set<Promise<void>>();

export const videoCapabilities = {
  probe: Boolean(Bun.which("ffprobe")),
  poster: Boolean(Bun.which("ffmpeg")),
};

function inputFormat(file: string) {
  const format = formats.get(extname(file).toLowerCase());
  if (!format) throw new Error("Unsupported video container");
  return ["-protocol_whitelist", "file", "-f", format];
}

async function runTool(args: string[], limit: number, timeout: number) {
  while (active.size >= maxVideoJobs) await Promise.race(active);
  const job = (async () => {
    const child = Bun.spawn(args, {
      stdin: "ignore",
      stderr: "ignore",
      stdout: "pipe",
      timeout,
      killSignal: "SIGKILL",
    });
    const reader = child.stdout.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > limit) throw new Error("Media tool output exceeded its limit");
        chunks.push(value);
      }
      if ((await child.exited) !== 0 || !size) throw new Error("Media tool exited without output");
      return Buffer.concat(chunks, size);
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      reader.releaseLock();
    }
  })();
  const finished = job.then(
    () => {},
    () => {},
  );
  active.add(finished);
  try {
    return await job;
  } finally {
    active.delete(finished);
  }
}

interface VideoStream {
  codec_type?: string;
  codec_name?: string;
  width?: number;
  height?: number;
  duration?: string;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  disposition?: { attached_pic?: number };
  side_data_list?: { rotation?: number }[];
  tags?: Record<string, string>;
}

interface ProbeResult {
  streams?: VideoStream[];
  format?: { duration?: string; tags?: Record<string, string> };
}

function positive(value: number) {
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

function frameRate(value?: string) {
  const [numerator, denominator] = (value ?? "").split("/").map(Number);
  return positive((numerator ?? 0) / (denominator ?? 1));
}

export async function probeVideo(file: string) {
  if (!videoCapabilities.probe) throw new Error("ffprobe is unavailable");
  const output = await runTool(
    [
      "ffprobe",
      "-v",
      "error",
      ...inputFormat(file),
      "-show_entries",
      "format=duration:format_tags:stream=codec_type,codec_name,width,height,duration,avg_frame_rate,r_frame_rate:stream_tags:stream_disposition=attached_pic:stream_side_data=rotation",
      "-of",
      "json",
      "-i",
      file,
    ],
    12 * 1024 * 1024,
    8000,
  );
  const info = JSON.parse(output.toString()) as ProbeResult;
  const stream = info.streams?.find(
    (entry) => entry.codec_type === "video" && !entry.disposition?.attached_pic,
  );
  const audio = info.streams?.find((entry) => entry.codec_type === "audio");
  if (!stream?.width || !stream.height) throw new Error("Video has no usable stream");
  const rotation =
    stream.side_data_list?.find((data) => data.rotation !== undefined)?.rotation ??
    Number(stream.tags?.rotate ?? 0);
  const rotated = Math.abs(rotation) % 180 === 90;
  return {
    format: extname(file).slice(1).toLowerCase(),
    width: rotated ? stream.height : stream.width,
    height: rotated ? stream.width : stream.height,
    duration: positive(Number(stream.duration)) ?? positive(Number(info.format?.duration)),
    frameRate: frameRate(stream.avg_frame_rate) ?? frameRate(stream.r_frame_rate),
    videoCodec: stream.codec_name,
    audioCodec: audio?.codec_name,
    tags: Object.fromEntries(
      Object.entries({ ...stream.tags, ...info.format?.tags }).map(([key, value]) => [
        key.toLowerCase(),
        value,
      ]),
    ),
  };
}

export async function videoPoster(file: string, duration?: number) {
  const offset = duration ? Math.min(4, duration / 8) : 0;
  const render = (seconds: number) =>
    runTool(
      [
        "ffmpeg",
        "-hide_banner",
        "-loglevel",
        "error",
        "-nostdin",
        "-threads",
        "1",
        "-ss",
        seconds.toFixed(3),
        ...inputFormat(file),
        "-i",
        file,
        "-map",
        "0:V:0",
        "-filter_threads",
        "1",
        "-vf",
        "scale=w='min(480,iw)':h='min(480,ih)':force_original_aspect_ratio=decrease,setsar=1",
        "-frames:v",
        "1",
        "-an",
        "-c:v",
        "libwebp",
        "-quality",
        "80",
        "-f",
        "image2pipe",
        "pipe:1",
      ],
      2 * 1024 * 1024,
      10000,
    );
  if (!offset) return render(0);
  return render(offset).catch(() => render(0));
}
