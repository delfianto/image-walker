import type { GenerationDetails } from "../shared/library";
export function settingsText(g: GenerationDetails) {
  return [
    g.source,
    ...(g.multipleOutputs ? ["Multiple outputs, branch may be ambiguous"] : []),
    ...g.positive.map((v) => "Prompt: " + v),
    ...g.textInputs.map((v) => "Text input: " + v),
    ...g.negative.map((v) => "Negative prompt: " + v),
    ...g.models.map((m) =>
      [
        m.kind + ": " + m.name,
        m.version && "Version: " + m.version,
        m.hash && "Hash: " + m.hash,
        m.strength && "Strength: " + m.strength,
      ]
        .filter(Boolean)
        .join(" · "),
    ),
    ...g.passes.flatMap((p) => [p.label, ...p.settings.map((s) => s.label + ": " + s.value)]),
    ...g.extraSettings.map((s) => s.label + ": " + s.value),
  ].join("\n");
}
