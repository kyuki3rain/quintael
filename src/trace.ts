import { readFile } from "node:fs/promises";
import type { Driven } from "./drive.ts";

// The two variables Quint itself writes the operation of a step in, so tools that read its traces
// can read these.
export const TAKEN = "mbt::actionTaken";
export const PICKS = "mbt::nondetPicks";

type State = Record<string, unknown>;
export interface Trace {
  "#meta": Record<string, unknown>;
  vars: string[];
  states: State[];
}

/** A step of any operation, each with a value picked for every argument. */
export function anyOperation(model: Driven, module: string): string {
  const all = Object.entries(model.operations).map(([op, args]) => {
    const picks = Object.entries(args).map(
      ([a, from]) => `nondet ${a} = ${module}::${from}.oneOf()\n`,
    );
    return `    { ${picks.join("      ")}      ${op}${params(Object.keys(args))} }`;
  });
  return `  action step = any {\n${all.join(",\n")}\n  }`;
}
export const params = (args: string[]) => (args.length ? `(${args.join(", ")})` : "");

/**
 * A run of the model in the Informal Trace Format: the operation of each step, its arguments, and
 * the model's variables after it. Which of them a product shows is for what plays it there to say.
 */
export async function readTrace(model: Driven, file: string): Promise<Trace> {
  const raw = JSON.parse(await readFile(file, "utf8")) as { states: State[] };
  const names = [...new Set(Object.values(model.operations).flatMap((a) => Object.keys(a)))].sort();
  return {
    "#meta": {
      format: "ITF",
      "format-description": "https://apalache-mc.org/docs/adr/015adr-trace.html",
      source: `${model.name}.qnt`,
    },
    vars: [TAKEN, PICKS, ...model.vars],
    states: raw.states.map((s, index) => {
      const taken = index === 0 ? "init" : String(s[TAKEN]);
      const own = Object.keys(model.operations[taken] ?? {});
      const picks = s[PICKS] as State;
      return {
        "#meta": { index },
        [TAKEN]: taken,
        [PICKS]: Object.fromEntries(
          names.map((n) => [n, own.includes(n) ? picks[n] : { tag: "None", value: UNIT }]),
        ),
        ...Object.fromEntries(model.vars.map((name) => [name, told(s, name)])),
      };
    }),
  };
}
const UNIT = { "#tup": [] };

/** The model's own variables go by their plain names in what Quint writes. */
function told(state: State, name: string): unknown {
  if (state[name] === undefined) throw new Error(`${name} が Quint の出した手順にありません`);
  return state[name];
}

const argsOf = (model: Driven, s: State): unknown[] =>
  Object.keys(model.operations[String(s[TAKEN])] ?? {}).map(
    (a) => ((s[PICKS] as State)[a] as { value: unknown }).value,
  );

/** The trace's operations as Quint calls, to be played again. */
export const calls = (model: Driven, t: Trace, module: string, mark = ""): string[] =>
  t.states.slice(1).map((s) => {
    const args = argsOf(model, s).map((v) => source(v, module));
    return `${s[TAKEN]}${mark}${params(args)}`;
  });

/** The trace as a Quint run of the model alone, expecting to see what it says. */
export function replay(model: Driven, t: Trace, module: string): string {
  const sees = t.states.map((s) => {
    const each = model.vars.map((name) => `${module}::${name} == ${source(s[name], module)}`);
    return `.expect(${each.join(" and ")})`;
  });
  return `init${sees[0]}${calls(model, t, module)
    .map((c, i) => `.then(${c})${sees[i + 1]}`)
    .join("")}`;
}

/** Whether the trace speaks of the operations and the variables the model has now. */
export const fits = (model: Driven, t: Trace): boolean =>
  JSON.stringify(t.vars) === JSON.stringify([TAKEN, PICKS, ...model.vars]) &&
  t.states.slice(1).every((s) => {
    if (typeof s?.[PICKS] !== "object") return false;
    const args = model.operations[String(s[TAKEN])];
    const picks = s[PICKS] as Record<string, { tag: string }>;
    const given = Object.keys(picks).filter((a) => picks[a]?.tag === "Some");
    return args !== undefined && given.sort().join() === Object.keys(args).sort().join();
  });

/** A traced value written in Quint. */
function source(v: unknown, module: string): string {
  const all = (x: unknown) => (x as unknown[]).map((y) => source(y, module));
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "boolean" || typeof v === "number") return String(v);
  if (Array.isArray(v)) return `[${all(v).join(", ")}]`;
  const o = v as State;
  if ("#bigint" in o) return `(${o["#bigint"]})`;
  if ("#set" in o) return `Set(${all(o["#set"]).join(", ")})`;
  if ("#tup" in o) return `(${all(o["#tup"]).join(", ")})`;
  if ("#map" in o)
    return `Map(${(o["#map"] as unknown[][]).map((kv) => all(kv).join(" -> ")).join(", ")})`;
  if ("tag" in o)
    return `${module}::${o.tag}${isUnit(o.value) ? "" : `(${source(o.value, module)})`}`;
  const fields = Object.entries(o).map(([k, x]) => `${k}: ${source(x, module)}`);
  return `{ ${fields.join(", ")} }`;
}
const isUnit = (v: unknown) => JSON.stringify(v) === JSON.stringify(UNIT);

/** For people: each operation, and what is seen after it. */
export const describe = (model: Driven, t: Trace): string[] =>
  t.states.slice(1).map((s) => {
    const seen = model.vars.map((name) => `${name}: ${show(s[name])}`);
    return `${s[TAKEN]}(${argsOf(model, s).map(show).join(", ")})${seen.length > 0 ? ` → ${seen.join(", ")}` : ""}`;
  });

function show(v: unknown): string {
  if (typeof v !== "object" || v === null) return String(v);
  if (Array.isArray(v)) return `[${v.map(show).join(", ")}]`;
  const o = v as State;
  if ("#bigint" in o) return String(o["#bigint"]);
  if ("#set" in o) return `{${(o["#set"] as unknown[]).map(show).join(", ")}}`;
  if ("#tup" in o) return `(${(o["#tup"] as unknown[]).map(show).join(", ")})`;
  if ("#map" in o)
    return `{${(o["#map"] as unknown[][]).map((kv) => kv.map(show).join(": ")).join(", ")}}`;
  if ("tag" in o) return `${o.tag}${isUnit(o.value) ? "" : `(${show(o.value)})`}`;
  return `{${Object.entries(o)
    .map(([k, x]) => `${k}: ${show(x)}`)
    .join(", ")}}`;
}

/** How far to look, near first, so that what is found is short. */
export function depths(steps: number): number[] {
  return [1, 2, 3, 4, 6, 8].filter((d) => d < steps).concat(steps);
}
