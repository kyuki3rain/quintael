import { TAKEN, type Trace } from "./trace.ts";

/**
 * A value without the particulars: how many there are in it and which case it is, not whose name or
 * what number. So the same thing happening to another is not a new thing.
 */
function shape(v: unknown): string {
  if (typeof v !== "object" || v === null) return typeof v === "boolean" ? `${v}` : "";
  if (Array.isArray(v)) return `[${v.length}]`;
  const of = v as Record<string, unknown>;
  if ("#bigint" in of) return "";
  if (Array.isArray(of["#set"])) return `{${of["#set"].length}}`;
  if (Array.isArray(of["#map"])) return `<${of["#map"].map((e) => shape(e[1])).sort()}>`;
  if (Array.isArray(of["#tup"])) return `(${of["#tup"].map(shape)})`;
  if ("tag" in of) return `${of.tag}${shape(of.value)}`;
  return `(${Object.entries(of).map(([k, x]) => k + shape(x))})`;
}

const common = (a: Set<string>, b: Set<string>) => [...a].filter((x) => b.has(x)).length;

/** A trace, and for each of its states the scenes the model names that it is. */
export interface Told {
  trace: Trace;
  scenes: string[][];
}

/** What is done in a trace: each operation, by what it was like before and after it. */
function moves({ trace, scenes }: Told): string[] {
  const vars = trace.vars.filter((name) => !name.startsWith("mbt::"));
  const like = trace.states.map((s, i) =>
    [...vars.map((name) => shape(s[name])), ...(scenes[i] ?? [])].join(";"),
  );
  return trace.states.slice(1).map((s, i) => `${s[TAKEN]} ${like[i]} ${like[i + 1]}`);
}

export interface Picked {
  traces: Trace[];
  /** How many moves there were in all that was tried, and how many are in what was picked. */
  seen: number;
  kept: number;
  /** For each scene the model names, how many traces it comes about in: tried, and picked. */
  scenes: { name: string; seen: number; kept: number }[];
}

/**
 * The few that show the most: each time the one with the most named scenes no picked one has, then
 * with the most moves. Once there are none left, it starts over with the rest, since the
 * particulars may matter after all.
 */
export function pick(told: Told[], count: number, names: string[]): Picked {
  const once = new Map(told.map((t) => [JSON.stringify(t.trace.states), t]));
  const tried = [...once.values()].map((t) => ({
    trace: t.trace,
    scenes: new Set(t.scenes.flat()),
    moves: new Set(moves(t)),
  }));
  type One = (typeof tried)[number];
  const every = (of: One[], what: "scenes" | "moves") => new Set(of.flatMap((r) => [...r[what]]));
  const all = { scenes: every(tried, "scenes"), moves: every(tried, "moves") };
  let left = { scenes: new Set(all.scenes), moves: new Set(all.moves) };
  let rest = tried;
  const picked: One[] = [];
  while (picked.length < count && rest.length > 0) {
    let best = rest[0] as One;
    let most: readonly [number, number] = [0, 0];
    for (const r of rest) {
      const fresh = [common(r.scenes, left.scenes), common(r.moves, left.moves)] as const;
      if (fresh[0] > most[0] || (fresh[0] === most[0] && fresh[1] > most[1]))
        [best, most] = [r, fresh];
    }
    if (most[0] + most[1] === 0 && left.moves.size < all.moves.size) {
      left = { scenes: new Set(all.scenes), moves: new Set(all.moves) };
      continue;
    }
    picked.push(best);
    rest = rest.filter((r) => r !== best);
    for (const s of best.scenes) left.scenes.delete(s);
    for (const m of best.moves) left.moves.delete(m);
  }
  const having = (of: One[], name: string) => of.filter((r) => r.scenes.has(name)).length;
  return {
    traces: picked.map((p) => p.trace),
    seen: all.moves.size,
    kept: every(picked, "moves").size,
    scenes: names.map((name) => ({ name, seen: having(tried, name), kept: having(picked, name) })),
  };
}
