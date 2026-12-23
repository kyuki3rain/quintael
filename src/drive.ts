import type { Model } from "./config.ts";
import { expressions, type Node, type Parsed, parse, reachable } from "./quint.ts";
import type { Shown } from "./spec.ts";

/** A model with its variables and what its `step` says of it, read from its syntax. */
export interface Driven extends Model {
  /** What can be done from outside, and the definition each argument is taken from. */
  operations: Record<string, Record<string, string>>;
  /** Its variables: what a test tells after each operation. */
  vars: string[];
  /**
   * What the requirements let people know, as paths into the variables: tests are chosen to end
   * where a difference shows there, not in something only the model knows.
   */
  observed: string[];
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
    observed: observedOf(defs, vars, fail),
    invariants: all("invariant"),
    observations: all("observation"),
  };
}

/** `_observed`: names of variables, or of parts of them. All of the variables when not told. */
function observedOf(defs: Map<string, Node>, vars: string[], fail: Fail): string[] {
  const list = defs.get("_observed")?.expr;
  if (!list) return vars;
  const paths = (list.args ?? []).map((a) => (a.kind === "str" ? String(a.value) : ""));
  if (list.opcode !== "List" || paths.length === 0 || !paths.every((p) => /^\w+(\.\w+)*$/.test(p)))
    fail('_observed には、変数の名前を並べてください（val _observed = ["free", "last.result"]）');
  for (const p of paths)
    if (!vars.includes(p.split(".")[0] ?? ""))
      fail(`_observed の ${p} は、このモデルの変数にありません`);
  return paths;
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
