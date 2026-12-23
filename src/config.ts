import { readdir, readFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { parse } from "yaml";

export const HOME = ".quintael";
/** What a person sets. */
export const CONFIG = `${HOME}/config.yml`;
/** What whoever writes the models says of each, for `generate` alone. */
export const COMPARE = `${HOME}/generate.yml`;

export interface Config {
  root: string;
  /** Where the models are: the `.qnt` files with a `step`. The others are what they import. */
  models: string;
  /** Where the generated tests go, a directory for each model. */
  tests: string;
  /** Run last by `check`, if there is one. */
  test?: string;
  steps: number;
  samples: number;
  seed: number | "random";
  /** By the model's name, what its tests are chosen to show a difference in. */
  compare: Record<string, string[]>;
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
  /** Paths into its variables, such as `last.result`; all of the variables when not told. */
  compare?: string[];
}

const isMap = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

async function readMap(path: string, known?: string[]): Promise<Record<string, unknown>> {
  const y: unknown = parse(await readFile(path, "utf8")) ?? {};
  if (!isMap(y)) throw new Error(`${path}: 形が違います`);
  const odd = Object.keys(y).filter((k) => known && !known.includes(k));
  if (odd.length > 0) throw new Error(`${path}: 知らない項目です: ${odd.join(", ")}`);
  return y;
}

export async function loadConfig(root: string): Promise<Config> {
  const path = join(root, CONFIG);
  const y = await readMap(path, ["models", "tests", "test", "steps", "samples", "seed"]).catch(
    (e) => {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
      throw new Error(`${CONFIG} がありません（quintael init）`);
    },
  );
  const text = (key: string, or: string) => {
    const v = y[key] ?? or;
    if (typeof v !== "string") throw new Error(`${path}: ${key} は文字です`);
    return v;
  };
  const count = (key: string, or: number) => {
    const v = y[key] ?? or;
    if (!Number.isSafeInteger(v) || Number(v) < 1)
      throw new Error(`${path}: ${key} は 1 以上の整数です`);
    return Number(v);
  };
  const seed = y.seed ?? 1;
  if (seed !== "random" && !(Number.isSafeInteger(seed) && Number(seed) >= 0))
    throw new Error(`${path}: seed は 0 以上の整数か random です`);
  const test = text("test", "");
  const compare = await readMap(join(root, COMPARE)).catch((e) => {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    return {};
  });
  const paths = (v: unknown) =>
    Array.isArray(v) && v.length > 0 && v.every((p) => /^\w+(\.\w+)*$/.test(String(p)));
  const wrong = Object.entries(compare).find(([, v]) => !paths(v))?.[0];
  if (wrong)
    throw new Error(
      `${COMPARE} の ${wrong} には、変数の名前を並べてください（${wrong}: [free, last.result]）`,
    );
  return {
    root,
    models: text("models", `${HOME}/models`),
    tests: text("tests", `${HOME}/tests`),
    ...(test === "" ? {} : { test }),
    steps: count("steps", 10),
    samples: count("samples", 20000),
    seed: seed as number | "random",
    compare: compare as Record<string, string[]>,
  };
}

export async function loadModels(config: Config): Promise<Model[]> {
  const dir = join(config.root, config.models);
  const files = (await readdir(dir).catch(() => [])).filter((f) => f.endsWith(".qnt")).sort();
  const texts = await Promise.all(files.map((f) => readFile(join(dir, f), "utf8")));
  const models: Model[] = [];
  for (const [i, f] of files.entries()) {
    const text = texts[i] ?? "";
    if (!/^\s*action\s+step\b/m.test(text)) continue;
    const name = f.slice(0, -".qnt".length);
    const compare = config.compare[name];
    models.push({
      name,
      text,
      imports: await importsOf(join(dir, f), text),
      steps: config.steps,
      samples: config.samples,
      ...(compare ? { compare } : {}),
    });
  }
  const alone = files.find((f) => !models.some((m) => f === `${m.name}.qnt` || f in m.imports));
  if (alone)
    throw new Error(`${config.models}/${alone} に step が無く、import しているモデルもありません`);
  const odd = Object.keys(config.compare).find((n) => !models.some((m) => m.name === n));
  if (odd) throw new Error(`${COMPARE} の ${odd}: そのモデルがありません`);
  return models;
}

/** The files a model is made of besides its own. They sit beside it. */
async function importsOf(path: string, text: string): Promise<Record<string, string>> {
  const found: Record<string, string> = {};
  const visit = async (of: string) => {
    for (const [, from = ""] of of.matchAll(/^\s*(?:import|export)\b[^"\n]*\bfrom\s*"([^"]*)"/gm)) {
      const file = `${/^\.\/(\w+)$/.exec(from)?.[1] ?? ""}.qnt`;
      if (file === ".qnt")
        throw new Error(`${path}: import できるのは、隣のファイル（"./名前"）です: ${from}`);
      if (file in found || file === basename(path)) continue;
      const other = await readFile(join(dirname(path), file), "utf8").catch(() => undefined);
      if (other === undefined) throw new Error(`${path}: import する ${file} がありません`);
      found[file] = other;
      await visit(other);
    }
  };
  await visit(text);
  return Object.fromEntries(Object.entries(found).sort(([a], [b]) => (a < b ? -1 : 1)));
}
