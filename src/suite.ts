import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, rmdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { type Config, code, type Model, QUINT, TEST_STEPS } from "./config.ts";
import type { Picked } from "./pick.ts";
import { quintVersion } from "./quint.ts";
import { TAKEN, type Trace } from "./trace.ts";

// Raised when the same model would get other tests.
const GENERATOR = 6;
const RECORD = "suite.json";
const TRACE = ".itf.json";

const settingsOf = (model: Model) => ({
  [TEST_STEPS]: model.testSteps,
  [QUINT.traces]: model.traces,
  keep: model.keep,
});

/** What a model's tests were made from. */
interface Record {
  model: string;
  seed: number;
  /** The settings that say which tests there are. Not `seed`: a flag may have told another. */
  settings: { [option: string]: number };
  tests: { [file: string]: string };
  /** For each scene the model names, how many of the tests it comes about in. */
  scenes: { [name: string]: number };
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

/** The same text however it was laid out since: a formatter may have gone over it. */
const plain = (text: string) => {
  const t = json(text) as Trace | undefined;
  return Array.isArray(t?.states) ? renderTrace(t) : text;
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

/**
 * The files there that were generated, with their text: those in the record, and those whose name
 * still tells what is in them, as after a merge that kept the record of one side. Any other was put
 * there by hand.
 */
async function generatedIn(dir: string, record: Record | undefined): Promise<Map<string, string>> {
  const files = await filesIn(dir);
  const texts = await Promise.all(
    files.map(async (f) => plain(await readFile(join(dir, f), "utf8"))),
  );
  const all = files.map((f, i) => [f, texts[i] ?? ""] as const);
  return new Map(
    all.filter(([f, t]) => Object.hasOwn(record?.tests ?? {}, f) || f.endsWith(tail(t))),
  );
}

/** Takes away what was generated there, and nothing else. */
export async function removeSuite(dir: string): Promise<void> {
  const made = await generatedIn(dir, await recordIn(dir));
  for (const f of [...made.keys(), RECORD]) await rm(join(dir, f));
  await rmdir(dir).catch(() => {});
}

const tail = (text: string) => `-${hash(text).slice(0, 8)}${TRACE}`;

/** Named after what it does; the same one twice is one file. */
function fileName(t: Trace, text: string): string {
  const ops = t.states.slice(1).map((s) => String(s[TAKEN]));
  return `${ops.slice(0, 5).join("-") || "init"}${tail(text)}`;
}

/** Puts the tests in place of those made before; how many there are now, and how many made by hand. */
export async function writeSuite(
  dir: string,
  model: Model,
  seed: number,
  { traces, scenes }: Picked,
) {
  const tests = new Map(
    traces.map((t) => {
      const text = renderTrace(t);
      return [fileName(t, text), text];
    }),
  );
  await mkdir(dir, { recursive: true });
  const before = await generatedIn(dir, await recordIn(dir));
  for (const f of before.keys()) if (!tests.has(f)) await rm(join(dir, f));
  for (const [f, text] of tests) await writeFile(join(dir, f), text);
  const record: Record = {
    model: madeFrom(model),
    seed,
    settings: settingsOf(model),
    tests: Object.fromEntries([...tests].map(([f, t]) => [f, hash(t)] as const).sort()),
    scenes: Object.fromEntries(scenes.map((s) => [s.name, s.kept])),
  };
  await writeFile(join(dir, RECORD), render(record));
  return { made: tests.size, byHand: (await filesIn(dir)).filter((f) => !tests.has(f)).length };
}

/** The scenes the model names that none of its tests shows. */
export const missing = async (dir: string): Promise<string[]> =>
  Object.entries((await recordIn(dir))?.scenes ?? {})
    .filter(([, n]) => n === 0)
    .map(([name]) => name);

/** Why the tests are not the model's, if they are not. */
export async function staleness(dir: string, model: Model): Promise<string | undefined> {
  if (!existsSync(join(dir, RECORD))) return "テスト群がまだありません";
  const record = await recordIn(dir);
  if (!record) return `${RECORD} を読めません`;
  if (record.model !== madeFrom(model)) return "テスト群が今のモデルより古いです";
  const told = Object.entries(settingsOf(model)).filter(([k, v]) => record.settings?.[k] !== v);
  if (told.length > 0)
    return `テスト群を作ったあとに設定が変わっています: ${told.map(([k, v]) => `${k === TEST_STEPS ? "テスト一本の長さ" : k} ${record.settings?.[k]} → ${v}`).join("、")}`;
  const there = await generatedIn(dir, record);
  const made = Object.entries(record.tests);
  if (made.some(([f, h]) => hash(there.get(f) ?? "") !== h))
    return "テスト群が作られたあとに書き換えられています";
  return there.size > made.length ? "前に作ったテストが残っています" : undefined;
}
