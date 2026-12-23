import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CONFIG, type Model } from "./config.ts";
import { expressions, inTemp, type Node, type Parsed, parse, quint, reachable } from "./quint.ts";
import type { Shown } from "./spec.ts";

/** A model with its variables and what its `step` says of it, read from its syntax. */
export interface Driven extends Model {
  /** What can be done from outside, and the definition each argument is taken from. */
  operations: Record<string, Record<string, string>>;
  /** Its variables: what a test tells after each operation. */
  vars: string[];
  /**
   * What tests are chosen to show a difference in, as paths into the variables: what the
   * requirements let people know, not something only the model does.
   */
  compared: string[];
  /** Its `invariant` definitions, which always hold, and its `observation` ones, which come about. */
  invariants: string[];
  observations: string[];
}

const RESERVED = ["init", "step", "same"];

/** Reads a model, and makes sure it is one Quintael can drive. What AEL has it show must be there. */
export async function drive(model: Model, shown: Shown[] = []): Promise<Driven> {
  const parsed = await parse(model.text, model.name, model.imports);
  const defs = new Map(
    parsed.declarations.filter((d) => d.kind === "def").map((d) => [d.name ?? "", d]),
  );
  const fail = (what: string): never => {
    throw new Error(`${model.name}.qnt: ${what}`);
  };
  for (const name of ["init", "step", ...shown.map((s) => s.def)])
    if (!defs.has(name)) fail(`${name} がありません`);
  for (const { id, kind, def } of shown) {
    const as = kind === "invariant" ? "invariant" : "observation";
    if (defs.get(def)?.qualifier !== as)
      fail(`${id} が指す ${def} は、${as} ${def} = ... の形で書いてください`);
  }
  const all = (as: string) => [...defs].filter(([, d]) => d.qualifier === as).map(([name]) => name);
  const operations = operationsOf(parsed, defs, fail);
  const vars = parsed.declarations.filter((d) => d.kind === "var").map((d) => d.name ?? "");
  for (const d of reachable(parsed, ["init", ...Object.keys(operations)]))
    for (const e of expressions(d.expr))
      if (e.opcode === "oneOf")
        fail(`${d.name} の中で値を選んでいます。外から渡す引数にし、step で選んでください`);
  return {
    ...model,
    operations,
    vars,
    compared: await comparedOf(model, vars),
    invariants: all("invariant"),
    observations: all("observation"),
  };
}

/** What the tests are to compare. The names are the model's, so they are looked up there. */
async function comparedOf(model: Model, vars: string[]): Promise<string[]> {
  if (!model.compare) return vars;
  const fail = (path: string) => {
    throw new Error(
      `${CONFIG} の compare: ${model.name} の ${path} は、モデルの変数か、その中の項目ではありません`,
    );
  };
  for (const p of model.compare) if (!vars.includes(p.split(".")[0] ?? "")) fail(p);
  // A part of a variable is there or not by its type, which Quint knows.
  const parts = model.compare.filter((p) => p.includes("."));
  if (parts.length > 0)
    await inTemp(async (dir) => {
      const file = join(dir, "quintael-parts.qnt");
      const vals = parts.map((p, i) => `  val p${i} = M::${p}`);
      await writeFile(
        file,
        `${model.text}\nmodule quintael_parts {\n  import ${model.name} as M\n${vals.join("\n")}\n}\n`,
      );
      const r = await quint(["typecheck", file]);
      if (r.code !== 0)
        fail(/^\s*\d+:\s*val p\d+ = M::([\w.]+)/m.exec(r.out)?.[1] ?? parts.join(", "));
    }, model.imports);
  return model.compare;
}

type Fail = (what: string) => never;

/** `step`: values picked from named sets, and a choice of operations that take them. */
function operationsOf(parsed: Parsed, defs: Map<string, Node>, fail: Fail) {
  const found: Driven["operations"] = {};
  const slice = (n: Node) => parsed.text.slice(...parsed.range(n)).trim();
  const visit = (n: Node | undefined, picked: Map<string, string>): void => {
    if (!n) return;
    const pick = n.opdef;
    if (n.kind === "let" && pick?.qualifier === "nondet") {
      const from = pick.expr?.opcode === "oneOf" ? pick.expr.args?.[0] : undefined;
      if (from?.kind !== "name" || !defs.has(from.name ?? ""))
        fail(
          `step の ${pick.name} は、このファイルで名前を付けた集合から選んでください（nondet ${pick.name} = 集合.oneOf()）`,
        );
      visit(n.expr, new Map([...picked, [pick.name ?? "", from.name ?? ""]]));
      return;
    }
    if (n.opcode === "actionAny" || (n.opcode === "actionAll" && n.args?.length === 1)) {
      for (const a of n.args ?? []) visit(a, picked);
      return;
    }
    const op = (n.kind === "name" ? n.name : n.kind === "app" ? n.opcode : undefined) ?? "";
    const def = defs.get(op);
    if (def?.qualifier !== "action")
      fail(`step には、値の選び方と操作だけを並べてください: ${slice(n)}`);
    if (RESERVED.includes(op)) fail(`操作の名前に使えません: ${op}`);
    const names = def.expr?.kind === "lambda" ? (def.expr.params ?? []).map((p) => p.name) : [];
    const given = (n.args ?? []).map((a) => (a.kind === "name" ? (a.name ?? "") : ""));
    if (given.some((g) => !picked.has(g)) || new Set(given).size < given.length)
      fail(`step で ${op} に渡すものは、nondet で一つずつ選んだ値にしてください: ${slice(n)}`);
    const args = Object.fromEntries(names.map((a, i) => [a, picked.get(given[i] ?? "") ?? ""]));
    if (op in found && JSON.stringify(found[op]) !== JSON.stringify(args))
      fail(`step の ${op} が、二通りの集合から選んでいます`);
    found[op] = args;
  };
  visit(defs.get("step")?.expr, new Map());
  return found;
}
