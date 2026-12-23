import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { availableParallelism, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { code } from "./config.ts";

const require = createRequire(import.meta.url);
const manifest = require.resolve("@informalsystems/quint/package.json");
const { version, bin } = require(manifest) as {
  version: string;
  bin: string | Record<string, string>;
};
const QUINT = join(dirname(manifest), typeof bin === "string" ? bin : (bin.quint ?? ""));
export const quintVersion = version;

export function quint(args: string[], node: string[] = []): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [...node, QUINT, ...args],
      { maxBuffer: 1 << 28, env: { ...process.env, NO_COLOR: "1" } },
      (e, stdout, stderr) =>
        resolve({ code: e ? (typeof e.code === "number" ? e.code : 1) : 0, out: stdout + stderr }),
    );
  });
}

/** Applies `work` to all, a few at a time; the results keep the order of `items`. */
export async function each<T, R>(items: T[], work: (item: T, i: number) => Promise<R>) {
  const out = new Array<R>(items.length);
  let next = 0;
  const lanes = Math.min(items.length, Math.max(1, availableParallelism() - 1), 8);
  await Promise.all(
    Array.from({ length: lanes }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await work(items[i] as T, i);
      }
    }),
  );
  return out;
}

/**
 * A place for the files Quint reads and writes, gone when `work` is done, with `files` in it. Our
 * own are named `quintael-…` there, so that no import finds one of them instead.
 */
export async function inTemp<T>(
  work: (dir: string) => Promise<T>,
  files: Record<string, string> = {},
): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "quintael-"));
  try {
    for (const [f, text] of Object.entries(files)) await writeFile(join(dir, f), text);
    return await work(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

// Beside this file, and with its extension: `.ts` here, `.js` once built.
const GITHUB = import.meta.url.replace(/quint(\.\w+)$/, "github$1");

/**
 * Runs Quint once, which has it get what it runs models with. Left to the first real use, runs side
 * by side would each get it, and break it for each other. It asks GitHub without a name, which is
 * often refused where many share an address, as in CI: a `GITHUB_TOKEN` there is, is used for it.
 */
export const readyQuint = () =>
  inTemp(
    async (dir) => {
      const r = await quint(
        ["run", join(dir, "ready.qnt"), "--max-samples", "1"],
        process.env.GITHUB_TOKEN ? ["--import", GITHUB] : [],
      );
      if (r.code !== 0)
        throw new Error(
          `Quint を動かせません。取りかけのものが残っているなら、~/.quint の rust-evaluator-* を消して、もう一度 init してください。rate limit と出ていたら、環境変数 GITHUB_TOKEN を渡すか、時間をおいてください:\n${r.out.trim()}`,
        );
    },
    { "ready.qnt": "module ready { var x: int action init = x' = 0 action step = x' = x }\n" },
  );

/** The parts of Quint's syntax tree that are used here. */
export interface Node {
  id: number;
  kind: string;
  name?: string;
  qualifier?: string;
  opcode?: string;
  value?: unknown;
  args?: Node[];
  expr?: Node;
  opdef?: Node;
  params?: { name: string }[];
  type?: { kind: string; fields?: { fields?: { fieldName: string; fieldType: Unit }[] } };
}
interface Unit {
  kind: string;
  fields?: { fields?: unknown[] };
}
export interface Parsed {
  text: string;
  declarations: Node[];
  /** The text of a node: from, and up to but not including. */
  range(node: Node): [number, number];
}

/**
 * What is wrong with a file, if Quint cannot read it: one line for each thing. Asked to write the
 * tree to a file, Quint writes that there too and says nothing. `names` has what a file is called
 * where it goes by another name here.
 */
async function wrongWith(
  file: string,
  ir: string,
  more: string[] = [],
  names: Record<string, string> = {},
): Promise<string[]> {
  const r = await quint(["parse", file, "--out", ir, ...more]);
  if (r.code === 0) return [];
  try {
    const { errors } = JSON.parse(await readFile(ir, "utf8")) as {
      errors: {
        explanation: string;
        locs: { source: string; start: { line: number; col: number } }[];
      }[];
    };
    const told = errors.map(({ explanation, locs }) => {
      const at = locs.map(({ source, start }) => {
        const name = basename(source);
        // Quint counts both from 0.
        return `${names[name] ?? name}:${start.line + 1}:${start.col + 1}`;
      });
      return at.length > 0 ? `${at.join(", ")}: ${explanation}` : explanation;
    });
    if (told.length > 0) return told;
  } catch {
    // Nothing to read there: what it said is all there is.
  }
  return [r.out.trim()];
}

export const parse = (
  text: string,
  module: string,
  imports: Record<string, string>,
): Promise<Parsed> =>
  inTemp(async (dir) => {
    const own = "quintael-m.qnt";
    const [ir, map] = [join(dir, "ir.json"), join(dir, "map.json")];
    await writeFile(join(dir, own), text);
    // Quint goes on without what it cannot read in a file that is imported, and does not say so:
    // each is read by itself too, and told first, since the model may only lack what was left out.
    const [ofModel, ...ofImports] = await Promise.all([
      wrongWith(join(dir, own), ir, ["--source-map", map], { [own]: `${module}.qnt` }),
      ...Object.keys(imports).map((f, i) => wrongWith(join(dir, f), join(dir, `import-${i}.json`))),
    ]);
    const first = [...new Set(ofImports.flat())];
    const wrong = first.length > 0 ? first : ofModel;
    if (wrong.length > 0) throw new Error(`${module}.qnt を読めません:\n${wrong.join("\n")}`);
    const tree = JSON.parse(await readFile(ir, "utf8")) as {
      modules: { name: string; declarations: Node[] }[];
    };
    const places = JSON.parse(await readFile(map, "utf8")) as {
      map: Record<string, [number, { index: number }, { index: number } | undefined]>;
    };
    const found = tree.modules.find((m) => m.name === module);
    if (!found || (code(text).match(/^\s*module\s+\w+/gm) ?? []).length > 1)
      throw new Error(`${module}.qnt にはモジュール ${module} を一つだけ書きます`);
    // Quint counts characters; a string here counts some of them, such as emoji, as two.
    const at = [0];
    for (const c of text) at.push((at.at(-1) ?? 0) + c.length);
    return {
      text,
      declarations: found.declarations,
      range: (node) => {
        const p = places.map[node.id];
        if (!p) throw new Error(`Quint が ${node.kind} の場所を教えません`);
        return [at[p[1].index] ?? text.length, at[(p[2] ?? p[1]).index + 1] ?? text.length];
      },
    };
  }, imports);

/** Every expression under a node, the node itself included. */
export function* expressions(node: Node | undefined): Generator<Node> {
  if (!node) return;
  yield node;
  for (const a of node.args ?? []) yield* expressions(a);
  yield* expressions(node.opdef);
  yield* expressions(node.expr);
}

/** The definitions the given ones are made of, themselves included. */
export function reachable(parsed: Parsed, from: string[]): Node[] {
  const defs = new Map(
    parsed.declarations.filter((d) => d.kind === "def").map((d) => [d.name ?? "", d]),
  );
  const seen = new Set<Node>();
  const visit = (name: string) => {
    const d = defs.get(name);
    if (!d || seen.has(d)) return;
    seen.add(d);
    for (const e of expressions(d.expr)) visit((e.kind === "app" ? e.opcode : e.name) ?? "");
  };
  from.forEach(visit);
  return parsed.declarations.filter((d) => seen.has(d));
}
