import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Driven } from "./drive.ts";
import { each, inTemp, quint } from "./quint.ts";
import { anyOperation, depths, params, readTrace, type Trace } from "./trace.ts";

/**
 * Orders of operations that break a promise, and what the search never reached. It samples, so
 * finding nothing is no proof.
 */
export interface Findings {
  holes: { promise: string; trace: Trace }[];
  never: string[];
}

const BROKE = /invariant violated|\[violation\]/i;

/** Quint's own words, with what to do where they do not say it. */
const explain = (out: string) =>
  /QNT202/.test(out)
    ? `${out.trim()}\n同じ名前の変数が、import した二つのモデルにあるようです。変数の名前は、モデルをまたいで変えてください`
    : out.trim();

export const findHoles = (
  model: Driven,
  promises: string[],
  scenes: string[],
  seed: number,
): Promise<Findings> =>
  inTemp(async (dir) => {
    const file = join(dir, "quintael-drive.qnt");
    const ops = Object.entries(model.operations).map(([op, args]) => {
      const p = params(Object.keys(args));
      return `  action ${op}${p} = M::${op}${p}`;
    });
    const watched = [...promises, ...scenes].map((p) => `  val ${p} = M::${p}`);
    // Said only to have Quint tell of a part that is not there.
    const seen = model.observed.map((p, i) => `  val quintael_seen${i} = M::${p}`);
    await writeFile(
      file,
      `${model.text}\nmodule quintael_drive {\n  import ${model.name} as M\n${ops.join("\n")}\n${[...new Set(watched), ...seen].join("\n")}\n  action init = M::init\n${anyOperation(model, "M")}\n}\n`,
    );
    const run = (steps: number, more: string[]) =>
      quint([
        ...["run", file, "--main", "quintael_drive", "--max-steps", `${steps}`],
        ...["--max-samples", `${model.samples}`, "--seed", `${seed}`, "--n-threads", "1", ...more],
      ]);
    // All at once first; only what breaks is looked at again, near first, for a short way there.
    const r = await run(model.steps, [
      ...(promises.length > 0 ? ["--invariants", ...promises] : []),
      ...(scenes.length > 0 ? ["--witnesses", ...scenes] : []),
    ]);
    if (r.code !== 0 && !BROKE.test(r.out)) throw new Error(explain(r.out));
    if (r.code !== 0) {
      const holes = await each(promises, async (promise, i) => {
        for (const depth of depths(model.steps)) {
          const out = join(dir, `${i}-${depth}.itf.json`);
          const r = await run(depth, ["--mbt", "--invariants", promise, "--out-itf", out]);
          if (r.code === 0) continue;
          if (!BROKE.test(r.out)) throw new Error(r.out.trim());
          return { promise, trace: await readTrace(model, out) };
        }
        return undefined;
      });
      return { holes: holes.filter((h) => h !== undefined), never: [] };
    }
    const never = scenes.filter((w) => {
      const n = new RegExp(`^${w} was (?:observed|witnessed) in (\\d+) `, "m").exec(r.out)?.[1];
      if (n === undefined) throw new Error(`Quint の出力を読めません:\n${r.out.trim()}`);
      return n === "0";
    });
    return { holes: [], never };
  }, model.imports);
