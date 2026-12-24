import type { Model } from "./config.ts";
import { drive } from "./drive.ts";
import { findHoles } from "./holes.ts";
import type { Shown } from "./spec.ts";
import { describe } from "./trace.ts";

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
  return ids.length > 0 ? `${ids.join(", ")}（${def}）` : `${def} `;
}

export async function checkModel(
  model: Model,
  shown: Shown[],
  seed: number,
  settled: boolean,
  /** For this search only. */
  effort: Partial<Pick<Model, "steps" | "samples">> = {},
): Promise<Outcome[]> {
  const what = `モデル ${model.name}`;
  try {
    // It was found right before it was pinned, and the same search would find the same.
    if (settled) {
      const looked: Outcome = {
        step: "model",
        what: `${what}（変わっていないので、調べ直していません）`,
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
        `${label(h.promise)}が破れる手順:`,
        ...describe(driven, h.trace).map((l, i) => `  ${i + 1}. ${l}`),
      ]),
      ...never.map(
        (n) => `${label(n)}の場面が一度も起きませんでした。探し足りないか、モデルが違います`,
      ),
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
  if (bad("spec")) return "要件（AEL）を修正してください（スキル quintael-ael）";
  if (bad("model"))
    return [
      "上を見て、どれかをしてください",
      "  - 対応や書き方が違う: モデルか verified_by を直す（スキル quintael-quint）",
      "  - 要件に書いてあるのに、モデルがそう動かない: モデルを直す（スキル quintael-quint）",
      "  - 要件が決まっていない、要件どおりでも破れる: 人に聞いて、要件を直す（スキル quintael-ael）",
    ].join("\n");
  if (bad("pin"))
    return `変えたのが上に挙げたものだけで、仕様が固まったなら、quintael pin を実行してください\n  頼まれていないものが混じっていたら、先に元へ戻してください`;
  if (!models)
    return "状態や順番が絡む要件があれば、モデルを書いてください（スキル quintael-quint）";
  return undefined;
}
