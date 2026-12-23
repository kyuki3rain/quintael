import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Config, Model } from "./config.ts";
import type { Suite } from "./generate.ts";
import { quintVersion } from "./quint.ts";
import { TAKEN, type Trace } from "./trace.ts";

// Raised when the same model would get other tests.
const GENERATOR = 1;
const RECORD = "suite.json";
const TRACE = ".itf.json";

/** What a model's tests were made from, and what they do not show. */
interface Record {
  model: string;
  seed: number;
  tried: number;
  missed: string[];
  tests: { [file: string]: string };
}

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
// Not how far was searched: tests stay right when only that is told otherwise.
const madeFrom = ({ name, text, imports, compare }: Model) =>
  hash(JSON.stringify([GENERATOR, quintVersion, name, text, imports, compare])).slice(0, 16);
/**
 * A model of other models is there for the promises across them; the tests are theirs. Told from the
 * text, so that nothing has to be parsed to say that nothing changed.
 */
export const hasTests = (model: Model) =>
  !Object.values(model.imports).some((text) => /^\s*var\s/m.test(text));
const render = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;

export const suiteDir = (config: Config, model: Model) =>
  join(config.root, config.testcases, model.name);

const filesIn = async (dir: string) =>
  (await readdir(dir).catch(() => [])).filter((f) => f.endsWith(TRACE)).sort();

export async function readTraces(dir: string): Promise<Trace[]> {
  return Promise.all(
    (await filesIn(dir)).map(async (f) => JSON.parse(await readFile(join(dir, f), "utf8"))),
  );
}

/** Named after what it does, so a test that stays keeps its file. */
function fileName(t: Trace, text: string): string {
  const ops = t.states.slice(1).map((s) => String(s[TAKEN]));
  return `${ops.slice(0, 5).join("-") || "init"}-${hash(text).slice(0, 8)}${TRACE}`;
}

export async function writeSuite(dir: string, model: Model, seed: number, s: Suite) {
  const tests = new Map(
    [...s.kept, ...s.added].map((t) => {
      const text = render(t);
      return [fileName(t, text), text];
    }),
  );
  await mkdir(dir, { recursive: true });
  for (const f of await filesIn(dir)) if (!tests.has(f)) await rm(join(dir, f));
  for (const [f, text] of tests) await writeFile(join(dir, f), text);
  const record: Record = {
    model: madeFrom(model),
    seed,
    tried: s.tried,
    missed: s.missed,
    tests: Object.fromEntries([...tests].map(([f, t]) => [f, hash(t)] as const).sort()),
  };
  await writeFile(join(dir, RECORD), render(record));
}

/** Why the tests are not the model's, if they are not. */
export async function staleness(dir: string, model: Model): Promise<string | undefined> {
  const text = await readFile(join(dir, RECORD), "utf8").catch(() => undefined);
  if (text === undefined) return "テスト群がまだありません";
  const record = JSON.parse(text) as Record;
  if (record.model !== madeFrom(model)) return "テスト群が今のモデルと設定より古いです";
  const files = await filesIn(dir);
  const same =
    files.join() === Object.keys(record.tests).sort().join() &&
    (await Promise.all(files.map((f) => readFile(join(dir, f), "utf8")))).every(
      (t, i) => hash(t) === record.tests[files[i] ?? ""],
    );
  return same ? undefined : "テスト群が作られたあとに書き換えられています";
}
