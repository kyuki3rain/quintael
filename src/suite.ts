import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, rmdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Config, code, type Model } from "./config.ts";
import { TAKEN, type Trace } from "./trace.ts";

const TRACE = ".itf.json";

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
/**
 * A model of other models is there for the promises across them; the tests are theirs. Told from the
 * text, so that nothing has to be parsed to say so.
 */
export const hasTests = (model: Model) =>
  !Object.values(model.imports).some((text) => /^\s*var\s/m.test(code(text)));
/** A line for each state, so that what differs is told by the operation. */
const renderTrace = ({ states, ...head }: Trace) => {
  const lines = Object.entries(head).map(
    ([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`,
  );
  const told = states.map((s) => `    ${JSON.stringify(s)}`).join(",\n");
  return `{\n${lines.join("\n")}\n  "states": [\n${told}\n  ]\n}\n`;
};

export const suiteDir = (config: Config, model: Model) =>
  join(config.root, config.testcases, model.name);

const filesIn = async (dir: string) =>
  (await readdir(dir).catch(() => [])).filter((f) => f.endsWith(TRACE)).sort();

const tail = (text: string) => `-${hash(text).slice(0, 8)}${TRACE}`;

/** Named after what it does, and what is in it; the same one twice is one file. */
function fileName(t: Trace, text: string): string {
  const ops = t.states.slice(1).map((s) => String(s[TAKEN]));
  return `${ops.slice(0, 5).join("-") || "init"}${tail(text)}`;
}

/** Whether a file is as it was generated: its name tells what is in it, however it is laid out. */
async function untouched(dir: string, file: string): Promise<boolean> {
  try {
    const trace = JSON.parse(await readFile(join(dir, file), "utf8")) as Trace;
    return Array.isArray(trace.states) && file.endsWith(tail(renderTrace(trace)));
  } catch {
    return false;
  }
}

/** Takes away what was generated there and is still as it was; how many there were. */
export async function clear(dir: string): Promise<number> {
  let n = 0;
  for (const f of await filesIn(dir))
    if (await untouched(dir, f)) {
      await rm(join(dir, f));
      n++;
    }
  // Earlier versions kept a record beside them.
  const record = join(dir, "suite.json");
  if (/^\{\s*"model":[\s\S]*"tests":/.test(await readFile(record, "utf8").catch(() => "")))
    await rm(record);
  await rmdir(dir).catch(() => {});
  return n;
}

/** Puts the tests in place of those made before; how many there are now, and how many others. */
export async function writeSuite(dir: string, traces: Trace[]) {
  const tests = new Map(
    traces.map((t) => {
      const text = renderTrace(t);
      return [fileName(t, text), text];
    }),
  );
  await clear(dir);
  await mkdir(dir, { recursive: true });
  const byHand = (await filesIn(dir)).filter((f) => !tests.has(f)).length;
  for (const [f, text] of tests) await writeFile(join(dir, f), text);
  return { made: tests.size, byHand };
}

/** Directories there that no model puts its tests in. */
export async function others(config: Config, models: Model[]): Promise<string[]> {
  const root = join(config.root, config.testcases);
  const now = models.filter(hasTests).map((m) => m.name);
  const dirs = await readdir(root, { withFileTypes: true }).catch(() => []);
  return dirs
    .filter((d) => d.isDirectory() && !now.includes(d.name))
    .map((d) => join(root, d.name))
    .sort();
}
