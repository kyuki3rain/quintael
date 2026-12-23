import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, rmdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Config, code, type Model, QUINT } from "./config.ts";
import { quintVersion } from "./quint.ts";
import { TAKEN, type Trace } from "./trace.ts";

// Raised when the same model would get other tests.
const GENERATOR = 5;
const RECORD = "suite.json";
const TRACE = ".itf.json";

const settingsOf = (model: Model) => ({
  [QUINT.steps]: model.steps,
  [QUINT.samples]: model.samples,
  [QUINT.traces]: model.traces,
});

/** What a model's tests were made from. */
interface Record {
  model: string;
  seed: number;
  /** The settings that say which tests there are. Not `seed`: a flag may have told another. */
  settings: { [option: string]: number };
  tests: { [file: string]: string };
}

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const madeFrom = ({ name, text, imports }: Model) =>
  hash(JSON.stringify([GENERATOR, quintVersion, name, text, imports])).slice(0, 16);
/**
 * A model of other models is there for the promises across them; the tests are theirs. Told from the
 * text, so that nothing has to be parsed to say that nothing changed.
 */
export const hasTests = (model: Model) =>
  !Object.values(model.imports).some((text) => /^\s*var\s/m.test(code(text)));
const render = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;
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

const json = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/** The record there, if it is one of ours: another tool may well name a file the same. */
async function recordIn(dir: string): Promise<Record | undefined> {
  const text = await readFile(join(dir, RECORD), "utf8").catch(() => "");
  const r = json(text) as Partial<Record> | undefined;
  return typeof r?.model === "string" && typeof r.tests === "object" ? (r as Record) : undefined;
}

/** Directories of tests made from a model that is no longer there, or no longer has any. */
export async function leftOver(config: Config, models: Model[]): Promise<string[]> {
  const root = join(config.root, config.testcases);
  const now = models.filter(hasTests).map((m) => m.name);
  const dirs = await readdir(root, { withFileTypes: true }).catch(() => []);
  const old = dirs.filter((d) => d.isDirectory() && !now.includes(d.name)).map((d) => d.name);
  const made = await Promise.all(
    old.map(async (d) => (await recordIn(join(root, d))) !== undefined),
  );
  return old
    .filter((_, i) => made[i])
    .sort()
    .map((d) => join(root, d));
}

/** Takes away what was generated there, and nothing else. */
export async function removeSuite(dir: string): Promise<void> {
  const { tests } = (await recordIn(dir)) ?? { tests: {} };
  const made = (await filesIn(dir)).filter((f) => f in tests);
  for (const f of [...made, RECORD]) await rm(join(dir, f));
  await rmdir(dir).catch(() => {});
}

/** Named after what it does; the same one twice is one file. */
function fileName(t: Trace, text: string): string {
  const ops = t.states.slice(1).map((s) => String(s[TAKEN]));
  return `${ops.slice(0, 5).join("-") || "init"}-${hash(text).slice(0, 8)}${TRACE}`;
}

/** Puts the tests in place of those there were; how many there are now. */
export async function writeSuite(dir: string, model: Model, seed: number, traces: Trace[]) {
  const tests = new Map(
    traces.map((t) => {
      const text = renderTrace(t);
      return [fileName(t, text), text];
    }),
  );
  await mkdir(dir, { recursive: true });
  for (const f of await filesIn(dir)) if (!tests.has(f)) await rm(join(dir, f));
  for (const [f, text] of tests) await writeFile(join(dir, f), text);
  const record: Record = {
    model: madeFrom(model),
    seed,
    settings: settingsOf(model),
    tests: Object.fromEntries([...tests].map(([f, t]) => [f, hash(t)] as const).sort()),
  };
  await writeFile(join(dir, RECORD), render(record));
  return tests.size;
}

/** Why the tests are not the model's, if they are not. */
export async function staleness(dir: string, model: Model): Promise<string | undefined> {
  if (!existsSync(join(dir, RECORD))) return "テスト群がまだありません";
  const record = await recordIn(dir);
  if (!record) return `${RECORD} を読めません`;
  if (record.model !== madeFrom(model)) return "テスト群が今のモデルより古いです";
  const told = Object.entries(settingsOf(model)).filter(([k, v]) => record.settings?.[k] !== v);
  if (told.length > 0)
    return `テスト群を作ったあとに設定が変わっています: ${told.map(([k, v]) => `${k} ${record.settings?.[k]} → ${v}`).join("、")}`;
  const files = await filesIn(dir);
  const same =
    files.join() === Object.keys(record.tests).sort().join() &&
    (await Promise.all(files.map((f) => readFile(join(dir, f), "utf8")))).every(
      (t, i) => hash(t) === record.tests[files[i] ?? ""],
    );
  return same ? undefined : "テスト群が作られたあとに書き換えられています";
}
