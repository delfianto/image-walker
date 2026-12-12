import { expect, test } from "bun:test";
import { interpretGeneration } from "./generation";
import { videoGenerationFields } from "./metadata";

test("extracts VideoHelperSuite-style nested tags without rounding graph seeds", () => {
  const embedded = videoGenerationFields({
    comment: `{
      "prompt":{"1":{"class_type":"KSampler","inputs":{"positive":"Forest in the rain","seed":9223372036854775807,"steps":20}}},
      "workflow":{"name":"Rain study","nodes":[{"id":1}]}
    }`,
  });
  expect(embedded.prompt).toContain("9223372036854775807");
  expect(embedded.workflow).toContain('"name":"Rain study"');
  const info = interpretGeneration(embedded, "forest.mp4");
  expect(info?.source).toBe("ComfyUI");
  expect(info?.positive).toEqual(["Forest in the rain"]);
  expect(info?.passes[0]?.settings).toContainEqual({ label: "Seed", value: "9223372036854775807" });
});

test("accepts explicitly tagged text prompts and leaves generic video comments alone", () => {
  const embedded = videoGenerationFields({
    prompt: '"Water running over smooth stones"',
    workflow: '{"nodes":[{"id":1}]}',
  });
  expect(interpretGeneration(embedded, "stones.webm")?.positive).toEqual([
    "Water running over smooth stones",
  ]);
  expect(
    interpretGeneration(videoGenerationFields({ prompt: "Morning mist" }), "mist.mp4")?.source,
  ).toBe("Embedded prompt");
  expect(
    interpretGeneration(
      videoGenerationFields({ comment: "Exported with my video editor" }),
      "plain.mp4",
    ),
  ).toBeNull();
});
