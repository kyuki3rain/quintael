import type { Model } from "./config.ts";
import { expressions, type Node, type Parsed, parse, reachable } from "./quint.ts";
import type { Shown } from "./spec.ts";
import { say } from "./words/index.ts";

/** A model with its variables and what its `step` says of it, read from its syntax. */
export interface Driven extends Model {
  /** What can be done from outside, and the definition each argument is taken from. */
  operations: Record<string, Record<string, string>>;
  /** Its variables: what a test tells after each operation. */
  vars: string[];
  /** Its `invariant` definitions, which always hold, and its `observation` ones, which come about. */
  invariants: string[];
  observations: string[];
}

const RESERVED = ["init", "step"];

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
    if (!defs.has(name)) fail(say.missing(name));
  for (const { id, kind, def } of shown) {
    const [as, other] =
      kind === "invariant"
        ? (["invariant", "observation"] as const)
        : (["observation", "invariant"] as const);
    const is = defs.get(def)?.qualifier;
    // One that is written well, only named in the wrong place, is not to be rewritten.
    if (is === other) fail(say.wrongPlace(id, def, as === "invariant"));
    if (is !== as) fail(say.badKind(id, def, as));
  }
  const all = (as: string) => [...defs].filter(([, d]) => d.qualifier === as).map(([name]) => name);
  const operations = operationsOf(parsed, defs, fail);
  const vars = parsed.declarations.filter((d) => d.kind === "var").map((d) => d.name ?? "");
  for (const d of reachable(parsed, ["init", ...Object.keys(operations)]))
    for (const e of expressions(d.expr))
      if (e.opcode === "oneOf") fail(say.picksInside(d.name ?? ""));
  return {
    ...model,
    operations,
    vars,
    invariants: all("invariant"),
    observations: all("observation"),
  };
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
        fail(say.unnamedSet(pick.name ?? ""));
      visit(n.expr, new Map([...picked, [pick.name ?? "", from.name ?? ""]]));
      return;
    }
    if (n.opcode === "actionAny" || (n.opcode === "actionAll" && n.args?.length === 1)) {
      for (const a of n.args ?? []) visit(a, picked);
      return;
    }
    const op = (n.kind === "name" ? n.name : n.kind === "app" ? n.opcode : undefined) ?? "";
    const def = defs.get(op);
    if (def?.qualifier !== "action") fail(say.onlyOperations(slice(n)));
    if (RESERVED.includes(op)) fail(say.reserved(op));
    const names = def.expr?.kind === "lambda" ? (def.expr.params ?? []).map((p) => p.name) : [];
    const given = (n.args ?? []).map((a) => (a.kind === "name" ? (a.name ?? "") : ""));
    if (given.some((g) => !picked.has(g)) || new Set(given).size < given.length)
      fail(say.badArguments(op, slice(n)));
    const args = Object.fromEntries(names.map((a, i) => [a, picked.get(given[i] ?? "") ?? ""]));
    if (op in found && JSON.stringify(found[op]) !== JSON.stringify(args)) fail(say.twoSets(op));
    found[op] = args;
  };
  visit(defs.get("step")?.expr, new Map());
  return found;
}
