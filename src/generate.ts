import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Driven } from "./drive.ts";
import { type Picked, pick } from "./pick.ts";
import { each, inTemp, quint } from "./quint.ts";
import { DRIVER, driver, readTrace } from "./trace.ts";

/** Out of how many the tests are picked, if `max-samples` is not less. More shows little more. */
const TRIED = 1000;

/**
 * Orders of operations the model allows, as Quint itself writes them for model-based testing: many
 * are tried, and the few that show the most are kept.
 */
export const generate = (model: Driven, seed: number): Promise<Picked> =>
  inTemp(async (dir) => {
    const file = join(dir, "quintael-drive.qnt");
    await writeFile(file, driver(model));
    const tried = Math.max(Math.min(model.samples, TRIED), model.traces);
    const r = await quint([
      ...["run", file, "--main", DRIVER, "--mbt", "--no-invariant", "--verbosity", "0"],
      ...["--n-traces", `${tried}`, "--max-steps", `${model.steps}`],
      ...["--max-samples", `${tried}`, "--seed", `${seed}`],
      // One thread: the same seed gives the same tests on any machine.
      ...["--n-threads", "1", "--out-itf", join(dir, "quintael-{seq}.itf.json")],
    ]);
    const files = (await readdir(dir)).filter((f) => f.endsWith(".itf.json")).sort();
    if (r.code !== 0 || files.length === 0)
      throw new Error(`${model.name}: 手順を作れませんでした:\n${r.out.trim()}`);
    return pick(await each(files, (f) => readTrace(model, join(dir, f))), model.traces);
  }, model.imports);
