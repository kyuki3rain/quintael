import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { QUINT, TEST_STEPS } from "./config.ts";
import type { Driven } from "./drive.ts";
import { type Picked, pick } from "./pick.ts";
import { each, inTemp, quint } from "./quint.ts";
import { DRIVER, driver, readScenes } from "./trace.ts";

/** What Quint said, but for running out of memory: of that there is only a trace of Node's own. */
function why(model: Driven, out: string): string {
  const less = `${QUINT.traces}（今は ${model.traces}）か、テスト一本の長さ（${TEST_STEPS}。省くと ${QUINT.steps}。今は ${model.testSteps}）を減らしてください`;
  if (/heap out of memory/.test(out)) return `メモリが足りません。${less}`;
  return out === ""
    ? `Quint が理由を出さずに終わりました。メモリが足りないのかもしれません。${less}`
    : `\n${out}`;
}

/**
 * Orders of operations the model allows, as Quint itself writes them for model-based testing: many
 * are tried, and the few that show the most are kept.
 */
export const generate = (model: Driven, seed: number): Promise<Picked> =>
  inTemp(async (dir) => {
    const file = join(dir, "quintael-drive.qnt");
    await writeFile(file, driver(model, true));
    const r = await quint([
      ...["run", file, "--main", DRIVER, "--mbt", "--no-invariant", "--verbosity", "0"],
      ...["--n-traces", `${model.traces}`, "--max-steps", `${model.testSteps + 1}`],
      ...["--max-samples", `${model.traces}`, "--seed", `${seed}`],
      // One thread: the same seed gives the same tests on any machine.
      ...["--n-threads", "1", "--out-itf", join(dir, "quintael-{seq}.itf.json")],
    ]);
    const files = (await readdir(dir)).filter((f) => f.endsWith(".itf.json")).sort();
    if (r.code !== 0 || files.length === 0)
      throw new Error(`${model.name}: 手順を作れませんでした: ${why(model, r.out.trim())}`);
    const told = await each(files, (f) => readScenes(model, join(dir, f), model.testSteps));
    return pick(told, model.keep, model.observations);
  }, model.imports);
