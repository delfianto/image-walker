import { expect, test } from "bun:test";
import { compareDetails, words } from "./compare";
import type { MediaDetails } from "../shared/library";

test("compares repeated LoRAs and passes without rounding seeds or conflating missing data", () => {
  const a: MediaDetails = {
    width: 100,
    height: 100,
    format: "png",
    generation: {
      source: "ComfyUI",
      positive: ["野花"],
      negative: [],
      textInputs: [],
      models: ["1", "0.8"].map((strength) => ({
        name: "Ink",
        kind: "LoRA",
        hash: "abc",
        strength,
      })),
      passes: ["10", "20"].map((value) => ({
        label: "Pass",
        settings: [
          { label: "Seed", value: "12345678901234567890" },
          { label: "Steps", value },
        ],
      })),
      workflow: null,
      apiGraph: null,
      extraSettings: [],
      multipleOutputs: true,
    },
  };
  const b = structuredClone(a);
  b.generation!.models[1].strength = "0.6";
  b.generation!.passes[1].settings[1].value = "30";
  const diff = () => compareDetails(a, b).filter((row) => row.a !== row.b);
  expect(diff().map((row) => row.b)).toEqual(["0.6", "30"]);
  b.generation!.passes[0].settings[0].value = "12345678901234567891";
  expect(diff()[1].a).toBe("12345678901234567890");
  b.generation = null;
  expect(diff()[0].b).toBeUndefined();
});
test("prompt differences preserve original strings and bound long inputs", () => {
  const a = "雲  in blue!",
    b = "雲 in red!";
  const parts = words(a, b)!;
  expect(
    parts
      .filter((p) => p.side !== "a")
      .map((p) => p.text)
      .join(""),
  ).toBe(b);
  expect(
    parts
      .filter((p) => p.side !== "b")
      .map((p) => p.text)
      .join(""),
  ).toBe(a);
  expect(words("x ".repeat(900), "y ".repeat(900))).toBeNull();
});
