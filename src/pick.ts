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

/** What comes about in a trace: each operation, by what it was like before and after it. */
function scenes(trace: Trace): string[] {
  const vars = trace.vars.filter((name) => !name.startsWith("mbt::"));
  const like = trace.states.map((s) => vars.map((name) => shape(s[name])).join(";"));
  return trace.states.slice(1).map((s, i) => `${s[TAKEN]} ${like[i]} ${like[i + 1]}`);
}

export interface Picked {
  traces: Trace[];
  /** How many scenes there were in all that was tried, and how many are in what was picked. */
  seen: number;
  kept: number;
}

/**
 * The few that show the most: each time the one with the most scenes no picked one has. Once there
 * are none left, it starts over with the rest, since the particulars may matter after all.
 */
export function pick(traces: Trace[], count: number): Picked {
  const once = new Map(traces.map((t) => [JSON.stringify(t.states), t]));
  let rest = [...once.values()].map((trace) => ({ trace, scenes: new Set(scenes(trace)) }));
  const all = new Set(rest.flatMap((r) => [...r.scenes]));
  const picked: typeof rest = [];
  let left = new Set(all);
  while (picked.length < count && rest.length > 0) {
    let best = rest[0] as (typeof rest)[number];
    let most = 0;
    for (const r of rest) {
      const fresh = [...r.scenes].filter((s) => left.has(s)).length;
      if (fresh > most) [best, most] = [r, fresh];
    }
    if (most === 0 && left.size < all.size) {
      left = new Set(all);
      continue;
    }
    picked.push(best);
    rest = rest.filter((r) => r !== best);
    for (const s of best.scenes) left.delete(s);
  }
  const kept = new Set(picked.flatMap((p) => [...p.scenes])).size;
  return { traces: picked.map((p) => p.trace), seen: all.size, kept };
}
