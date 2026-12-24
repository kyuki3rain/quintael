import type { Model } from "./config.ts";
import { drive } from "./drive.ts";
import { findHoles } from "./holes.ts";
import type { Shown } from "./spec.ts";
import { describe } from "./trace.ts";
import { say } from "./words/index.ts";

/** One thing `check` looked at. */
export interface Outcome {
  /** The step it belongs to, for what to do next. */
  step: "spec" | "model" | "pin";
  what: string;
  ok: boolean;
  detail: string[];
}

/** A definition in a model, by what it stands for in AEL if anything. */
export function labelOf(shown: Shown[], def: string): string {
  const ids = shown.filter((s) => s.def === def).map((s) => s.id);
  return say.name(ids, def);
}

export async function checkModel(
  model: Model,
  shown: Shown[],
  seed: number,
  settled: boolean,
  /** For this search only. */
  effort: Partial<Pick<Model, "steps" | "samples">> = {},
): Promise<Outcome[]> {
  const what = say.model(model.name);
  try {
    // It was found right before it was pinned, and the same search would find the same.
    if (settled) {
      const looked: Outcome = {
        step: "model",
        what: say.unchanged(what),
        ok: true,
        detail: [],
      };
      return [looked];
    }
    const driven = await drive({ ...model, ...effort }, shown);
    const label = (def: string) => labelOf(shown, def);
    const { holes, never } = await findHoles(driven, seed);
    const detail = [
      ...holes.flatMap((h) => [
        say.breaks(label(h.promise)),
        ...describe(driven, h.trace).map((l, i) => `  ${i + 1}. ${l}`),
      ]),
      ...never.map((n) => say.never(label(n))),
    ];
    const looked: Outcome = { step: "model", what, ok: detail.length === 0, detail };
    return [looked];
  } catch (e) {
    return [
      {
        step: "model",
        what,
        ok: false,
        detail: String(e instanceof Error ? e.message : e).split("\n"),
      },
    ];
  }
}

/** What to do after a check: the first step that is not right yet, since the later ones follow it. */
export function nextStep(outcomes: Outcome[], models: boolean): string | undefined {
  const bad = (step: Outcome["step"]) => outcomes.some((o) => o.step === step && !o.ok);
  if (bad("spec")) return say.fixSpec;
  if (bad("model")) return say.fixModel;
  if (bad("pin")) return say.runPin;
  return models ? undefined : say.writeModel;
}
