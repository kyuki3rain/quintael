import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { QUINT, TEST_STEPS } from "./config.ts";
import type { Driven } from "./drive.ts";
import { type Picked, pick } from "./pick.ts";
import { each, inTemp, quint } from "./quint.ts";
import { DRIVER, driver, readScenes } from "./trace.ts";
import { say } from "./words/index.ts";

/** What Quint said, but for running out of memory: of that there is only a trace of Node's own. */
function why(model: Driven, out: string): string {
  const less = say.makeLess(QUINT.traces, model.traces, TEST_STEPS, QUINT.steps, model.testSteps);
  if (/heap out of memory/.test(out)) return say.noMemory(less);
  return out === "" ? say.noReason(less) : `\n${out}`;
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
      throw new Error(say.notMade(model.name, why(model, r.out.trim())));
    const told = await each(files, (f) => readScenes(model, join(dir, f), model.testSteps));
    return pick(told, model.keep, model.observations);
  }, model.imports);
