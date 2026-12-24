import { posix } from "node:path";
import { ael } from "./ael.ts";
import type { Outcome } from "./check.ts";
import type { Config, Model } from "./config.ts";
import { say } from "./words/index.ts";

/**
 * What AEL has a model show: the entry, and the definition that stands for it there. An invariant's
 * always holds; a requirement's is a scene that comes about.
 */
export interface Shown {
  id: string;
  kind: "invariant" | "requirement";
  def: string;
}

export interface Spec {
  outcomes: Outcome[];
  /** By the model's name; undefined when AEL could not read the spec at all. */
  shown: Map<string, Shown[]> | undefined;
  /** Models whose Quint files, and all they stand for, are as they were pinned. */
  settled: Set<string>;
  /** The files that `ael pin` would record anew. */
  pending: string[];
}

interface Key {
  kind: string;
  id: string;
}
interface Entity {
  entity: { key: Key; loc: { file: string } };
  impl_binding?: {
    verified_by?: { kind: string; path?: string; purpose?: string }[];
    /** Why something is not verified, as `impl.Gap` tells it. */
    unverified?: { reason: string }[];
  };
}
interface Diagnostic {
  severity: string;
  rule: string;
  message: string;
  loc?: { file: string; line: number };
}

const json = <T>(text: string): T | undefined => {
  try {
    return JSON.parse(text) as T;
  } catch {
    return undefined;
  }
};

/** What was pinned is not what is there now, or was never pinned: `ael pin` is what settles it. */
const unpinned = (d: Diagnostic) => /^drift\/|^pin\/needs-update$/.test(d.rule);

/**
 * What AEL says, sorted by what to do about it, and whether each model stands for what AEL says it
 * does. AEL is where that is written: `verified_by` names the model's file, and `purpose` the
 * definition in it, which a requirement may do without. One of the entries in a file of `.ael/`
 * names that file too: AEL pins what is named there, so a changed text stays an error until it is
 * pinned again, commits or not.
 */
export async function checkSpec(config: Config, models: Model[]): Promise<Spec> {
  const { root } = config;
  const checked = await ael(root, ["check", "--json"]);
  const found = json<{ diagnostics: Diagnostic[] }>(checked.stdout)?.diagnostics;
  const all = await ael(root, ["inspect", "--all", "--json"]);
  const entities = all.code === 0 ? json<{ matches: Entity[] }>(all.stdout)?.matches : undefined;

  // An edit of the spec waits for a person, who accepts it by committing it: nothing to put right.
  const wrong = (found ?? []).filter(
    (d) => d.severity === "error" && d.rule !== "spec/readonly" && !unpinned(d),
  );
  const outcomes: Outcome[] = [
    {
      step: "spec",
      what: say.spec,
      ok: found !== undefined && entities !== undefined && wrong.length === 0,
      detail:
        found === undefined || (entities === undefined && wrong.length === 0)
          ? (found === undefined ? checked.out : all.out).trim().split("\n")
          : wrong.map((d) => `${d.loc ? `${d.loc.file}:${d.loc.line} ` : ""}${d.message}`),
    },
  ];
  if (found === undefined || entities === undefined)
    return { outcomes, shown: undefined, settled: new Set(), pending: [] };

  const link = links(config, models, entities);
  outcomes.push({
    step: "model",
    what: say.links,
    ok: link.wrong.length === 0,
    detail: [...link.wrong, ...link.notes],
  });
  // AEL does not look at the pins while the spec itself is wrong: silence says nothing then.
  if (wrong.length > 0) return { outcomes, shown: link.shown, settled: new Set(), pending: [] };
  const { none, pending, dropped } = pinsOf(found.filter(unpinned), entities);
  // The text of a requirement alone: only a person or an AI can tell whether the model is still right.
  const files = pending.map((f) => {
    const stale = models.filter((m) => {
      const own = filesOfModel(config, m);
      return (
        !own.some((x) => pending.includes(x)) &&
        entities.some(
          (e) => e.entity.loc.file === f && filesOf(e).some((x) => own.includes(x ?? "")),
        )
      );
    });
    return stale.length > 0 ? say.modelLeft(f, stale.map((m) => m.name).join(", ")) : f;
  });
  outcomes.push({
    step: "pin",
    what: none || files.length + dropped.length > 0 ? say.notPinned : say.pin,
    ok: !none && files.length + dropped.length === 0,
    detail: [...(none ? [say.neverPinned] : []), ...files, ...dropped],
  });
  const settled = models.filter((m) => {
    const own = filesOfModel(config, m);
    const from = entities.filter((e) => filesOf(e).some((f) => own.includes(f ?? "")));
    // Nor does it name one that no entry stands for: what is not pinned is not settled.
    return (
      !none &&
      own.every((f) => entities.some((e) => filesOf(e).includes(f))) &&
      ![...own, ...from.map((e) => e.entity.loc.file)].some((f) => pending.includes(f))
    );
  });
  return {
    outcomes,
    shown: link.shown,
    settled: new Set(settled.map((m) => m.name)),
    pending: none
      ? [...new Set(entities.flatMap(filesOf))].filter((f) => f !== undefined).sort()
      : [...pending, ...dropped],
  };
}

/** What AEL says of the pins: whether there are none, the files that differ, and what is no longer there. */
function pinsOf(found: Diagnostic[], entities: Entity[]) {
  const there = new Set(entities.map((e) => `${e.entity.key.kind}.${e.entity.key.id}`));
  const pending = new Set<string>();
  const dropped = new Set<string>();
  let none = false;
  for (const { message } of found) {
    const [, file = message] = /`([^`]+)`/.exec(message) ?? [];
    if (file !== ".ael/ael.pins") {
      pending.add(file);
      continue;
    }
    // It names the pins first when there are none, and when they have what the spec no longer does.
    const [, was, key] = /records the verifier file `([^`]+)` for ([^\s,]+)/.exec(message) ?? [];
    if (was && key) dropped.add(there.has(key) ? say.unnamed(key, was) : say.gone(key));
    else if (/is missing/.test(message)) none = true;
    else dropped.add(message);
  }
  return { none, pending: [...pending].sort(), dropped: [...dropped].sort() };
}

const pathOf = (config: Config, file: string) => posix.join(config.models, file);
const filesOfModel = (config: Config, m: Model) =>
  [`${m.name}.qnt`, ...Object.keys(m.imports)].map((f) => pathOf(config, f));
const filesOf = (e: Entity) => (e.impl_binding?.verified_by ?? []).map((v) => v.path);

function links(config: Config, models: Model[], entities: Entity[]) {
  const shown = new Map<string, Shown[]>(models.map((m) => [m.name, []]));
  const wrong: string[] = [];
  const notes: string[] = [];
  const texts = new Set<string>();
  for (const e of entities) {
    const { kind, id } = e.entity.key;
    const { file } = e.entity.loc;
    if (filesOf(e).some((f) => f?.startsWith(`${config.models}/`))) texts.add(file);
    if (kind !== "invariant" && kind !== "requirement") continue;
    let any = false;
    for (const v of e.impl_binding?.verified_by ?? []) {
      const model = models.find((m) => v.path === pathOf(config, `${m.name}.qnt`));
      if (!model) continue;
      any = true;
      const def = v.purpose?.trim() ?? "";
      if (/^[A-Za-z_]\w*$/.test(def)) shown.get(model.name)?.push({ id, kind, def });
      else if (kind === "invariant" || def !== "")
        wrong.push(say.badPurpose(id, v.path ?? "", kind === "invariant"));
    }
    const gaps = (e.impl_binding?.unverified ?? []).map((g) => g.reason.trim());
    notes.push(...gaps.map((reason) => say.gap(id, reason)));
    if (any || gaps.length > 0 || kind !== "invariant") continue;
    // Something else may well verify it. The text of the spec itself is no such thing.
    const others = (e.impl_binding?.verified_by ?? []).filter((v) => !v.path?.startsWith(".ael/"));
    if (others.length > 0)
      notes.push(say.gap(id, say.elsewhere(others.map((v) => v.path ?? v.kind).join(", "))));
    else wrong.push(say.noModelFor(id));
  }
  // A file no entry names is pinned by none, and could change without anyone being told.
  const named = new Set(entities.flatMap(filesOf));
  for (const f of [...new Set(models.flatMap((m) => filesOfModel(config, m)))].sort())
    if (!named.has(f)) wrong.push(say.unnamedModel(f));
  // Pins are for whole files, so one entry naming the text is enough for all that are in it.
  for (const f of [...texts].sort()) if (!named.has(f)) wrong.push(say.unnamedSpec(f));
  return { shown, wrong, notes };
}

/** What `ael pin` does, and nothing else. */
export async function pin(root: string): Promise<void> {
  const r = await ael(root, ["pin"]);
  if (r.code !== 0) throw new Error(`${say.pinFailed}\n${r.out.trim()}`);
}
