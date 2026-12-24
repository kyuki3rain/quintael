import { readFile } from "node:fs/promises";
import type { Driven } from "./drive.ts";
import { say } from "./words/index.ts";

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

export const DRIVER = "quintael_drive";
/** Which scenes the state before was, told in the state after it. */
const SCENES = "quintael_scenes";

/**
 * The model and what runs it: its operations by their own names, with values picked under the names
 * of their arguments, since those are what Quint writes in a trace. `step` may call them otherwise.
 * With `tell`, it also writes which scenes come about. Quint cannot ask that of the state it is
 * making, only of the one it is in: each is told a step late, so a trace is made one step longer.
 */
export function driver(model: Driven, tell = false): string {
  const ops = Object.entries(model.operations).map(([op, args]) => {
    const p = params(Object.keys(args));
    return `action ${op}${p} = M::${op}${p}`;
  });
  const watched = [
    ...model.invariants.map((p) => `invariant ${p} = M::${p}`),
    ...model.observations.map((o) => `observation ${o} = M::${o}`),
  ];
  const scenes = tell ? model.observations : [];
  const told = (value: (scene: string) => string) =>
    scenes.length > 0
      ? `${SCENES}' = { ${scenes.map((o) => `${o}: ${value(o)}`).join(", ")} }`
      : undefined;
  const parts = [
    `import ${model.name} as M`,
    ...(scenes.length > 0
      ? [`var ${SCENES}: { ${scenes.map((o) => `${o}: bool`).join(", ")} }`]
      : []),
    ...ops,
    ...watched,
    `action init = ${all(
      "M::init",
      told(() => "false"),
    )}`,
    `action step = ${all(
      anyOperation(model, "M"),
      told((o) => `M::${o}`),
    )}`,
  ];
  return `${model.text}\nmodule ${DRIVER} {\n  ${parts.join("\n  ")}\n}\n`;
}

const all = (action: string, more?: string) => (more ? `all { ${action}, ${more} }` : action);

/** A step of any operation, each with a value picked for every argument. */
function anyOperation(model: Driven, module: string): string {
  const each = Object.entries(model.operations).map(([op, args]) => {
    const picks = Object.entries(args).map(
      ([a, from]) => `nondet ${a} = ${module}::${from}.oneOf()\n`,
    );
    return `    { ${picks.join("      ")}      ${op}${params(Object.keys(args))} }`;
  });
  return `any {\n${each.join(",\n")}\n  }`;
}
const params = (args: string[]) => (args.length ? `(${args.join(", ")})` : "");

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
/** Traces of a driver that tells the scenes, without what was only made to tell them. */
export async function readScenes(
  model: Driven,
  file: string,
  steps: number,
): Promise<{ trace: Trace; scenes: string[][] }> {
  const { states } = JSON.parse(await readFile(file, "utf8")) as { states: State[] };
  const trace = await readTrace(model, file);
  trace.states = trace.states.slice(0, steps + 1);
  // One that got stuck before its end has no state after the last to tell what that was.
  const scenes = trace.states.map((_, i) => {
    const told = states[i + 1]?.[SCENES] as Record<string, boolean> | undefined;
    return model.observations.filter((o) => told?.[o]);
  });
  return { trace, scenes };
}
const UNIT = { "#tup": [] };

/** The model's own variables go by their plain names in what Quint writes. */
function told(state: State, name: string): unknown {
  if (state[name] === undefined) throw new Error(say.notInTrace(name));
  return state[name];
}

const argsOf = (model: Driven, s: State): unknown[] =>
  Object.keys(model.operations[String(s[TAKEN])] ?? {}).map(
    (a) => ((s[PICKS] as State)[a] as { value: unknown }).value,
  );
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
