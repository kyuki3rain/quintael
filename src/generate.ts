import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Driven } from "./drive.ts";
import { inTemp, quint } from "./quint.ts";
import { DRIVER, driver, readTrace, type Trace } from "./trace.ts";

/** Orders of operations the model allows, as Quint itself writes them for model-based testing. */
export const generate = (model: Driven, seed: number): Promise<Trace[]> =>
  inTemp(async (dir) => {
    const file = join(dir, "quintael-drive.qnt");
    await writeFile(file, driver(model));
    const r = await quint([
      ...["run", file, "--main", DRIVER, "--mbt", "--no-invariant", "--verbosity", "0"],
      ...["--n-traces", `${model.traces}`, "--max-steps", `${model.steps}`],
      ...["--max-samples", `${Math.max(model.samples, model.traces)}`, "--seed", `${seed}`],
      // One thread: the same seed gives the same tests on any machine.
      ...["--n-threads", "1", "--out-itf", join(dir, "quintael-{seq}.itf.json")],
    ]);
    const files = (await readdir(dir)).filter((f) => f.endsWith(".itf.json"));
    if (r.code !== 0 || files.length === 0)
      throw new Error(`${model.name}: 手順を作れませんでした:\n${r.out.trim()}`);
    return Promise.all(files.map((f) => readTrace(model, join(dir, f))));
  }, model.imports);
