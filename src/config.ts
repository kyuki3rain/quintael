import { readdir, readFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { parse } from "yaml";
import { say, speak } from "./words/index.ts";

export const HOME = ".quintael";
export const CONFIG = `${HOME}/config.yml`;

export interface Config {
  root: string;
  /** What people read is in the first, the requirements in the second; that one is for the skills. */
  language: string;
  aelLanguage: string;
  /** Where the models are: the `.qnt` files with a `step`. The others are what they import. */
  models: string;
  /** Where the generated tests go, a directory for each model. */
  testcases: string;
  steps: number;
  samples: number;
  /** How long one test is. */
  testSteps: number;
  seed: number | "random";
  /** How many orders of operations `generate` tries of each model, and how many it keeps as tests. */
  traces: number;
  keep: number;
}

/** A model as it is written: one Quint file, and what it imports. */
export interface Model {
  name: string;
  text: string;
  /** The files it imports, directly or not, by name: the same text, so the same model. */
  imports: Record<string, string>;
  /** How long one order of operations is, and how many are tried. */
  steps: number;
  samples: number;
  /** How long one of its tests is, how many are made, and how many of those are kept. */
  testSteps: number;
  traces: number;
  keep: number;
}

/** Quint without its comments, so that what is only written about is not taken for code. */
export const code = (text: string) =>
  text.replace(/"[^"]*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (found) =>
    found.startsWith('"') ? found : found.replace(/[^\n]/g, " "),
  );

/** The settings that are handed to Quint go by the names of its own options. */
export const QUINT = { steps: "max-steps", samples: "max-samples", traces: "n-traces" } as const;

export const TEST_STEPS = "test-steps";

const isMap = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

async function readMap(path: string, known: string[]): Promise<Record<string, unknown>> {
  const y: unknown = parse(await readFile(path, "utf8")) ?? {};
  if (!isMap(y)) throw new Error(say.badShape(path));
  // Before anything is told of it.
  if (typeof y.language === "string") speak(y.language);
  if ("test" in y) throw new Error(say.noTest(path));
  const odd = Object.keys(y).filter((k) => !known.includes(k));
  if (odd.length > 0) throw new Error(say.unknownKeys(path, odd.join(", ")));
  return y;
}

export async function loadConfig(root: string): Promise<Config> {
  const path = join(root, CONFIG);
  const y = await readMap(path, [
    "language",
    "ael-language",
    "models",
    "testcases",
    ...Object.values(QUINT),
    TEST_STEPS,
    "keep",
    "seed",
  ]).catch((e) => {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    throw new Error(say.noConfig(CONFIG));
  });
  const text = (key: string, or: string) => {
    const v = y[key] ?? or;
    if (typeof v !== "string") throw new Error(say.notText(path, key));
    return v;
  };
  const count = (key: string, or: number) => {
    const v = y[key] ?? or;
    if (!Number.isSafeInteger(v) || Number(v) < 1) throw new Error(say.notCount(path, key));
    return Number(v);
  };
  const seed = y.seed ?? 1;
  if (seed !== "random" && !(Number.isSafeInteger(seed) && Number(seed) >= 0))
    throw new Error(say.notSeed(path));
  const steps = count(QUINT.steps, 20);
  return {
    root,
    language: text("language", "en"),
    aelLanguage: text("ael-language", "en"),
    models: text("models", `${HOME}/models`),
    testcases: text("testcases", `${HOME}/testcases`),
    steps,
    testSteps: count(TEST_STEPS, steps),
    samples: count(QUINT.samples, 20000),
    seed: seed as number | "random",
    traces: count(QUINT.traces, 1000),
    keep: count("keep", 30),
  };
}

export async function loadModels(config: Config): Promise<Model[]> {
  const dir = join(config.root, config.models);
  const files = (await readdir(dir).catch(() => [])).filter((f) => f.endsWith(".qnt")).sort();
  const texts = await Promise.all(files.map((f) => readFile(join(dir, f), "utf8")));
  const models: Model[] = [];
  for (const [i, f] of files.entries()) {
    const text = texts[i] ?? "";
    if (!/^\s*action\s+step\b/m.test(code(text))) continue;
    const name = f.slice(0, -".qnt".length);
    models.push({
      name,
      text,
      imports: await importsOf(join(dir, f), text),
      steps: config.steps,
      samples: config.samples,
      testSteps: config.testSteps,
      traces: config.traces,
      keep: config.keep,
    });
  }
  const alone = files.find((f) => !models.some((m) => f === `${m.name}.qnt` || f in m.imports));
  if (alone) throw new Error(say.noStep(`${config.models}/${alone}`));
  return models;
}

/** The files a model is made of besides its own. They sit beside it. */
async function importsOf(path: string, text: string): Promise<Record<string, string>> {
  const found: Record<string, string> = {};
  const visit = async (of: string) => {
    for (const [, from = ""] of code(of).matchAll(
      /^\s*(?:import|export)\b[^"\n]*\bfrom\s*"([^"]*)"/gm,
    )) {
      const file = `${/^\.\/(\w+)$/.exec(from)?.[1] ?? ""}.qnt`;
      if (file === ".qnt") throw new Error(say.farImport(path, from));
      if (file in found || file === basename(path)) continue;
      const other = await readFile(join(dirname(path), file), "utf8").catch(() => undefined);
      if (other === undefined) throw new Error(say.noImport(path, file));
      found[file] = other;
      await visit(other);
    }
  };
  await visit(text);
  return Object.fromEntries(Object.entries(found).sort(([a], [b]) => (a < b ? -1 : 1)));
}
