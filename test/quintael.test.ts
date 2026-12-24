import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { play, traces } from "../examples/replay.mjs";
import { run } from "../src/ael.ts";
import { pick } from "../src/pick.ts";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));

/** One seat, taken and left; `leave` as told, and more operations if there are. */
const seat = (leave = "holder == who", more = "", ops = "") => `module seat {
  type Result = Quiet | Ok | Taken | NotYours
  pure val PEOPLE = Set("a", "b")
  var holder: str
  var result: Result
  action init = all { holder' = "", result' = Quiet }
  action take(who: str): bool =
    if (holder == "" or holder == who) all { holder' = who, result' = Ok }
    else all { holder' = holder, result' = Taken }
  action leave(who: str): bool =
    if (${leave}) all { holder' = "", result' = Ok }
    else all { holder' = holder, result' = NotYours }
  invariant taken = result == Taken implies holder != ""
  observation someoneWaits = result == Taken
  action step = { nondet who = PEOPLE.oneOf() any { take(who), leave(who)${ops} } }
${more}}
`;
const CONFIG = "language: ja\nmax-steps: 5\nmax-samples: 2000\nn-traces: 200\nkeep: 30\n";

// Stands in for AEL, as far as it is used here: `pin` records what names which file, `check` tells
// what differs, in the words of AEL.
const AEL = `#!/usr/bin/env node
const [command] = process.argv.slice(2);
const fs = require("node:fs");
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, "utf8") : undefined);
const bound = JSON.parse(read("bound.json") ?? "[]");
const named = bound.flatMap((b) => b.verified_by.map((v) => [b.kind + "." + b.id, v.path]));
const files = [...new Set(named.map(([, f]) => f))];
if (command === "init") fs.mkdirSync(".ael");
if (command === "pin") fs.writeFileSync("pins", JSON.stringify(named.map(([k, f]) => [k, f, read(f)])));
if (command === "inspect") console.log(JSON.stringify({ matches: bound.map((b) => ({
  entity: { key: { kind: b.kind, id: b.id }, loc: { file: b.at ?? ".ael/seat.k" } },
  impl_binding: { verified_by: b.verified_by, unverified: b.unverified },
})) }));
if (command === "check") {
  const pins = JSON.parse(read("pins") ?? "[]");
  const diagnostics = files.filter((f) => !pins.some((p) => p[1] === f && p[2] === read(f))).map((f) => ({
    severity: "error", rule: "drift/verifier-modified", message: "verifier file \`" + f + "\` changed",
  }));
  for (const [key, f] of pins.filter((p) => !named.some((n) => n[0] === p[0] && n[1] === p[1])))
    diagnostics.push({ severity: "warning", rule: "pin/needs-update", message: "\`.ael/ael.pins\` records the verifier file \`" + f + "\` for " + key + ", but the spec no longer binds it. Run \`ael pin\`." });
  if (!read("pins")) diagnostics.splice(0, diagnostics.length, { severity: "warning", rule: "pin/needs-update", message: "\`.ael/ael.pins\` is missing. The spec binds 2 signature(s), verifier(s), or label(s) that are not pinned. Run \`ael pin\`." });
  diagnostics.push({ severity: "error", rule: "spec/readonly", message: "uncommitted edit" });
  console.log(JSON.stringify({ diagnostics }));
  process.exit(3);
}
`;
const file = (path: string, purpose?: string) => ({ kind: "file", path, purpose });
const SPEC = file(".ael/seat.k");
const SEAT = ".quintael/models/seat.qnt";
const takes = (scene = "someoneWaits") => ({
  kind: "requirement",
  id: "take_a_seat",
  verified_by: [file(SEAT, scene), SPEC],
});

async function project(model = seat(), scene?: string) {
  const root = await mkdtemp(join(tmpdir(), "quintael-test-"));
  const ael = join(root, "fake-ael.cjs");
  await writeFile(ael, AEL);
  await chmod(ael, 0o755);
  process.env.QUINTAEL_AEL = ael;
  const cli = (...args: string[]) => run(process.execPath, [CLI, ...args], root);
  const init = await cli("init", "--language", "ja");
  assert.equal(init.code, 0, init.out);
  const models = join(root, ".quintael/models");
  await writeFile(join(models, "seat.qnt"), model);
  await writeFile(join(root, ".quintael/config.yml"), CONFIG);
  await writeFile(join(root, ".ael/seat.k"), "one person");
  const bind = (...entries: object[]) =>
    writeFile(join(root, "bound.json"), JSON.stringify([takes(scene), ...entries]));
  await bind();
  const pin = async () => {
    const r = await cli("pin");
    assert.equal(r.code, 0, r.out);
  };
  const tests = join(root, ".quintael/testcases/seat");
  const files = async () => (await readdir(tests)).filter((f) => f.endsWith(".itf.json"));
  return { root, cli, models, tests, files, bind, pin };
}

/** A seat in plain code; `wrong` makes it let anyone leave for another. */
function room(wrong = false) {
  let holder = "";
  return {
    init: () => {
      holder = "";
      return { result: "Quiet" };
    },
    take: ({ who }: { who: string }) => {
      if (holder !== "" && holder !== who) return { result: "Taken" };
      holder = who;
      return { result: "Ok" };
    },
    leave: ({ who }: { who: string }) => {
      if (holder !== who && !(wrong && holder !== "")) return { result: "NotYours" };
      holder = "";
      return { result: "Ok" };
    },
  };
}

describe("quintael", { concurrency: 3 }, () => {
  test("tests are made from the model, are the same each time, and tell a wrong product", async () => {
    const { cli, tests, files, root, pin } = await project();
    const early = await cli("check");
    assert.equal(early.code, 1);
    assert.match(early.out, /✗ pin がまだ[\s\S]*次: [\s\S]* pin を実行/);
    const refused = await cli("generate");
    assert.equal(refused.code, 1);
    assert.match(refused.out, /まだ固まっていません/);
    await pin();
    // Whether there are tests, and what a product makes of them, is nothing to `check`.
    assert.equal((await cli("check")).code, 0);

    const made = await cli("generate");
    assert.equal(made.code, 0, made.out);
    assert.match(made.out, /seat: テスト \d+ 本/);
    for (const t of traces(tests)) await play(t, room());
    const wrong = await Promise.allSettled(traces(tests).map((t) => play(t, room(true))));
    assert.ok(wrong.some((r) => r.status === "rejected"));

    const all = async () =>
      Promise.all((await files()).map((f) => readFile(join(tests, f), "utf8")));
    const first = await all();
    assert.equal((await cli("generate")).code, 0);
    assert.deepEqual(await all(), first);

    // It used to run the product: one told to still is not to think it does.
    await writeFile(join(root, ".quintael/config.yml"), `${CONFIG}test: echo product-ran\n`);
    const checked = await cli("check");
    assert.equal(checked.code, 1);
    assert.match(checked.out, /test は無くなりました/);
    assert.doesNotMatch(checked.out, /product-ran/);
  });

  test("a test tells the operation and its arguments by their own names, whatever step says", async () => {
    const made = async (model: string) => {
      const { cli, tests, pin } = await project(model);
      await pin();
      assert.equal((await cli("generate")).code, 0);
      return traces(tests).flatMap((t) => t.states.slice(1));
    };
    const picked = (s: Record<string, unknown>) =>
      (s["mbt::nondetPicks"] as Record<string, { tag: string }>).who?.tag;
    const other = await made(
      seat().replace("nondet who = PEOPLE.oneOf() any { take(who), leave(who)", (s) =>
        s.replaceAll("who", "p"),
      ),
    );
    assert.ok(other.length > 0 && other.every((s) => picked(s) === "Some"));
    const one = await made(seat().replace("any { take(who), leave(who) }", "take(who)"));
    assert.ok(one.length > 0 && one.every((s) => s["mbt::actionTaken"] === "take"));
  });

  test("the tests kept are the few that show the most, a state on each line", async () => {
    // How many are in, after each operation; who it is makes no new scene.
    const trace = (...ins: string[][]) => ({
      "#meta": {},
      vars: ["mbt::actionTaken", "in"],
      states: ins.map((who) => ({ "mbt::actionTaken": "go", in: { "#set": who } })),
    });
    const short = trace([], ["a"]);
    const other = trace([], ["b"]);
    const long = trace([], ["a"], ["a", "b"]);
    const told = [short, other, long, short].map((trace) => ({ trace, scenes: [] as string[][] }));
    assert.deepEqual(pick(told, 1, []), { traces: [long], seen: 2, kept: 2, scenes: [] });
    // Room for more is filled with the rest, none of them twice.
    assert.deepEqual(pick(told, 9, []).traces, [long, short, other]);
    // A scene the model names comes first, however little else there is with it.
    const named = [
      { trace: long, scenes: [] },
      { trace: other, scenes: [[], ["rare"]] },
    ];
    const one = pick(named, 1, ["rare", "never"]);
    assert.deepEqual(one.traces, [other]);
    assert.deepEqual(one.scenes, [
      { name: "rare", seen: 1, kept: 1 },
      { name: "never", seen: 0, kept: 0 },
    ]);

    const { cli, tests, files, pin } = await project();
    await pin();
    const made = await cli("generate");
    assert.match(made.out, /seat: テスト 30 本（探した中の (\d+) 通りの動きのうち \1 を通る）/);
    for (const f of await files()) {
      const lines = (await readFile(join(tests, f), "utf8")).trimEnd().split("\n");
      const from = lines.indexOf('  "states": [') + 1;
      const states = lines.slice(from, -2).map((l) => JSON.parse(l.replace(/,$/, "")));
      assert.deepEqual(JSON.parse(lines.join("\n")).states, states);
    }
  });

  test("each scene the model names is in a test, and the ones that are in none are told", async () => {
    const more = `  observation bothIn = false
  observation bGotIt = holder == "b" and result == Ok
`;
    const { root, cli, tests } = await project(seat(undefined, more));
    // Seen in the tests themselves: what is counted is what is there.
    const having = (is: (s: Record<string, unknown>) => boolean) =>
      traces(tests).filter((t) => t.states.some(is)).length;
    const result = (s: Record<string, unknown>) => (s.result as { tag: string }).tag;
    const write = (config: string) => writeFile(join(root, ".quintael/config.yml"), config);
    // A scene that cannot come about is an error to `check`; here it is only what `generate` says.
    await run(process.execPath, [join(root, "fake-ael.cjs"), "pin"], root);
    for (const steps of [5, 1]) {
      await write(`${CONFIG}test-steps: ${steps}\n`);
      const made = await cli("generate");
      assert.equal(made.code, 0, made.out);
      const waits = having((s) => result(s) === "Taken");
      const got = having((s) => s.holder === "b" && result(s) === "Ok");
      assert.equal(waits > 0, steps > 1);
      assert.match(made.out, new RegExp(`take_a_seat（someoneWaits）: ${waits} 本`));
      assert.match(made.out, new RegExp(`bGotIt: ${got} 本`));
      assert.match(made.out, /bothIn: 0 本 {2}← .*test-steps/);
      assert.ok(traces(tests).every((t) => t.states.length === steps + 1));
      assert.ok(traces(tests).every((t) => !JSON.stringify(t).includes("quintael_")));
    }
    // Short tests do not make the search short.
    assert.doesNotMatch((await cli("check", "--all")).out, /someoneWaits）の場面が一度も/);
    await write(`${CONFIG}test-steps: 5\nkeep: 1\n`.replace("keep: 30\n", ""));
    assert.match((await cli("generate")).out, /テスト 1 本/);
  });

  test("running out of memory is told as that, with what to make less of", async () => {
    const { root, cli, files, pin } = await project();
    await pin();
    await writeFile(
      join(root, ".quintael/config.yml"),
      "language: ja\nmax-steps: 50\nn-traces: 20000\n",
    );
    const before = process.env.NODE_OPTIONS;
    process.env.NODE_OPTIONS = "--max-old-space-size=100";
    const r = await cli("generate").finally(() => {
      if (before === undefined) delete process.env.NODE_OPTIONS;
      else process.env.NODE_OPTIONS = before;
    });
    assert.equal(r.code, 1);
    assert.match(
      r.out,
      /メモリが足りません。n-traces（今は 20000）か、.*今は 50）を減らしてください\n$/,
    );
    assert.doesNotMatch(r.out, /GCs|FATAL/);
    assert.deepEqual(await files().catch(() => []), []);
  });

  test("a changed model gets tests of its own in place of the old ones", async () => {
    const { cli, models, tests, pin } = await project();
    await pin();
    assert.equal((await cli("generate")).code, 0);
    // Now anyone may leave for the one who holds the seat.
    await writeFile(join(models, "seat.qnt"), seat('holder != ""'));
    await pin();
    const before = await Promise.allSettled(traces(tests).map((t) => play(t, room(true))));
    assert.ok(before.some((r) => r.status === "rejected"));
    assert.equal((await cli("generate")).code, 0);
    for (const t of traces(tests)) await play(t, room(true));
    const checked = await cli("check");
    assert.equal(checked.code, 0, checked.out);
  });

  test("a broken promise is shown as the way there, by the invariant it stands for", async () => {
    const { root, cli, bind, models } = await project(
      seat(undefined, '  invariant own_leaves = result == NotYours implies holder != ""\n'),
    );
    // What the model says always holds is looked at whether or not AEL names it.
    assert.match((await cli("check")).out, /own_leaves が破れる手順:/);
    const invariant = (id: string, ...verified_by: object[]) => ({
      kind: "invariant",
      id,
      verified_by,
    });
    await bind(invariant("own", file(SEAT, "own_leaves"), SPEC), invariant("alone"));
    const r = await cli("check");
    assert.equal(r.code, 1);
    assert.match(
      r.out,
      /own（own_leaves）が破れる手順:\n\s+1\. leave\([ab]\) → holder: , result: NotYours\n/,
    );
    assert.match(r.out, /✗ 要件とモデルの対応\n\s+alone を確かめるモデルがありません/);
    await bind(invariant("own", file(SEAT, "own_leaves"), SPEC));
    const refused = await cli("pin");
    assert.equal(refused.code, 1);
    assert.match(refused.out, /記録しませんでした/);
    assert.equal(existsSync(join(root, "pins")), false);
    assert.match(r.out, /次: [\s\S]*モデルを直す[\s\S]*人に聞いて、要件を直す/);

    await bind(invariant("own", file(SEAT, "nowhere"), SPEC));
    assert.match((await cli("check")).out, /seat\.qnt: nowhere がありません/);
    await bind(invariant("own", file(SEAT, "someoneWaits"), SPEC));
    assert.match(
      (await cli("check")).out,
      /someoneWaits は Requirement の verified_by に挙げ、own には invariant/,
    );
    await bind({ ...takes("taken"), id: "scene" });
    assert.match(
      (await cli("check")).out,
      /taken は Invariant の verified_by に挙げ、scene には obs/,
    );
    await writeFile(join(models, "seat.qnt"), seat("holder == who", "  val plain = true\n"));
    await bind(invariant("own", file(SEAT, "plain"), SPEC));
    assert.match((await cli("check")).out, /own が指す plain は、invariant plain = /);
    await bind(invariant("own", file(SEAT), SPEC));
    assert.match((await cli("check")).out, /✗ 要件とモデルの対応[\s\S]*（purpose）には/);
    // One entry naming the file it is in is enough for the others there; with none, it is asked for.
    await bind(invariant("own", file(SEAT, "own_leaves")));
    assert.match((await cli("check")).out, /✓ 要件とモデルの対応/);
    await writeFile(
      join(root, "bound.json"),
      JSON.stringify([invariant("own", file(SEAT, "own_leaves"))]),
    );
    assert.match((await cli("check")).out, /\.ael\/seat\.k の要件のどれか一つの verified_by に/);
  });

  test("a model is made of the files it imports, and one of others is searched whole", async () => {
    const { cli, models, bind } = await project(
      seat()
        .replace("module seat {", 'module seat {\n  import people.* from "./people"')
        .replace('Set("a", "b")', "NAMES"),
    );
    await writeFile(
      join(models, "people.qnt"),
      'module people { pure val NAMES = Set("a", "b") }\n',
    );
    assert.match((await cli("check")).out, /people\.qnt を verified_by に挙げている/);
    await writeFile(
      join(models, "till.qnt"),
      `module till {
  import people.* from "./people"
  import seat as S from "./seat"
  pure val WHO = NAMES
  var paid: Set[str]
  action init = all { S::init, paid' = Set() }
  action sit(who: str): bool = all { S::take(who), paid' = paid }
  action pay(who: str): bool = all { S::holder' = S::holder, S::result' = S::result, paid' = paid.union(Set(who)) }
  invariant onlySeated = paid.forall(p => S::holder == p)
  action step = { nondet w = WHO.oneOf() any { sit(w), pay(w) } }
}
`.replace("S::holder' = S::holder, S::result' = S::result", "S::keep"),
    );
    await writeFile(
      join(models, "seat.qnt"),
      (await readFile(join(models, "seat.qnt"), "utf8")).replace(
        "  invariant taken",
        "  action keep = all { holder' = holder, result' = result }\n  invariant taken",
      ),
    );
    await bind(
      {
        kind: "requirement",
        id: "people",
        verified_by: [file(".quintael/models/people.qnt"), SPEC],
      },
      {
        kind: "invariant",
        id: "seated",
        verified_by: [file(".quintael/models/till.qnt", "onlySeated"), SPEC],
      },
    );
    const r = await cli("check");
    assert.match(r.out, /✓ モデル seat/);
    assert.match(
      r.out,
      /✗ モデル till\n\s+seated（onlySeated）が破れる手順:\n\s+1\. pay\([ab]\) → paid: \{[ab]\}\n/,
    );
    assert.doesNotMatch(r.out, /テスト群 till/);
  });

  test("what the search never reached, or cannot search, is not taken for good", async () => {
    const never = await project(
      seat("holder == who", '  observation third = holder == "c"\n'),
      "third",
    );
    assert.match(
      (await never.cli("check")).out,
      /✗ モデル seat[\s\S]*take_a_seat（third）の場面が一度も起きません/,
    );
    const picks = await project(
      seat("holder == who", "  action any1 = { nondet w = PEOPLE.oneOf() take(w) }\n", ", any1"),
    );
    assert.match((await picks.cli("check")).out, /any1 の中で値を選んでいます/);
    // What `step` may say is told, not guessed.
    const { cli, models } = picks;
    const told = async (from: string, to: string, by: RegExp) => {
      await writeFile(join(models, "seat.qnt"), seat().replace(from, to));
      assert.match((await cli("check")).out, by);
    };
    await told("leave(who) }", 'leave("a") }', /leave に渡すものは、nondet で/);
    await told("leave(who) }", "holder' = who }", /値の選び方と操作だけを並べて/);
    await told("nondet who = PEOPLE", 'nondet who = Set("a")', /名前を付けた集合から選んで/);
    // The place is told right after characters a string counts as two.
    await told(
      "action step = { nondet who = PEOPLE.oneOf() any { take(who), leave(who) }",
      "// 🎉🎉\n  action step = { nondet who = PEOPLE.oneOf() any { take(who), holder' = who }",
      /並べてください: holder' = who\n/,
    );
    await told("action step", "action stop", /seat\.qnt に step が無く/);
  });

  test("a model that cannot be read is told why and where, also in a file it imports", async () => {
    const { cli, models } = await project();
    const told = async (file: string, text: string, why: RegExp) => {
      await writeFile(join(models, file), text);
      const r = await cli("check");
      assert.equal(r.code, 1);
      assert.match(r.out, why);
      assert.doesNotMatch(r.out, /quintael-m/);
    };
    // Its own names may not be Quint's.
    await told(
      "seat.qnt",
      seat().replace("module seat {", "module seat {\n  pure val next = 1"),
      /seat\.qnt を読めません:\n\s+seat\.qnt:2:\d+: .*'next' is redefined/,
    );
    await told(
      "seat.qnt",
      seat().replace("result' = Quiet }", "result' = }"),
      /seat\.qnt を読めません:\n\s+seat\.qnt:6:\d+: .*QNT000/,
    );
    await writeFile(
      join(models, "seat.qnt"),
      seat().replace("module seat {", 'module seat {\n  import people.* from "./people"'),
    );
    await told(
      "people.qnt",
      "module people {\n  pure val =\n}\n",
      /seat\.qnt を読めません:\n\s+people\.qnt:\d+:\d+: .*QNT000/,
    );
  });

  test("a requirement changed alone stays an error until pinned", async () => {
    const { root, cli, pin } = await project();
    await pin();
    assert.equal((await cli("check")).code, 0);
    // What is as it was pinned is not searched again, unless told to.
    assert.match((await cli("check")).out, /✓ モデル seat（変わっていない/);
    assert.match((await cli("check", "--all")).out, /✓ モデル seat\n/);
    assert.match((await cli("check", "seat")).out, /✓ モデル seat\n/);
    // Another way to search is for that once: too short a way never gets there.
    const short = await cli("check", "--max-steps", "1");
    assert.match(short.out, /✗ モデル seat\n\s+take_a_seat（someoneWaits）の場面が一度も/);
    assert.match(
      (await cli("check", "--seed", "random")).out,
      /^seed: \d+\n[\s\S]*✓ モデル seat\n/,
    );
    assert.match((await cli("check", "--max-samples", "0")).out, /--max-samples は 1 以上/);
    await writeFile(join(root, ".ael/seat.k"), "a person");
    const changed = await cli("check");
    assert.equal(changed.code, 1);
    assert.match(changed.out, /✗ pin がまだ\n\s+\.ael\/seat\.k（モデル seat は前のまま/);
    await pin();
    assert.equal((await cli("check")).code, 0);
  });

  test("what is gone from the spec is told by its name, and models apart from it stay settled", async () => {
    const { root, cli, models, bind, pin } = await project();
    await writeFile(join(models, "two.qnt"), seat().replace("module seat", "module two"));
    await writeFile(join(root, ".ael/two.k"), "two");
    const TWO = ".quintael/models/two.qnt";
    const two = (id: string, ...verified_by: object[]) => ({
      kind: "invariant",
      id,
      at: ".ael/two.k",
      verified_by,
    });
    const stays = two("stays", file(TWO, "taken"), file(".ael/two.k"));
    await bind(stays, two("goes", file(TWO, "taken")));
    assert.match((await cli("check")).out, /✗ pin がまだ\n\s+まだ一度も pin していません\n/);
    await pin();

    await writeFile(join(root, ".ael/two.k"), "one less");
    await bind(stays);
    const { out, code } = await cli("check");
    assert.equal(code, 1);
    assert.match(out, /\.ael\/two\.k（モデル two は前のまま.*\n\s+invariant\.goes はもう無い/);
    assert.doesNotMatch(out, /一度も/);
    assert.match(out, /✓ モデル seat（変わっていない/);
    assert.match(out, /✓ モデル two\n/);
    assert.match(
      (await cli("pin")).out,
      /記録しました:\n\s+\.ael\/two\.k\n\s+invariant\.goes はもう無い/,
    );
    assert.equal((await cli("check")).code, 0);

    // Still there, but standing for something else now.
    await bind(
      two("stays", file(SEAT, "taken"), file(".ael/two.k")),
      two("new", file(TWO, "taken")),
    );
    assert.match(
      (await cli("check")).out,
      /invariant\.stays は \.quintael\/models\/two\.qnt をもう/,
    );
  });

  test("a test put there by hand is left alone; those made before are not, whoever laid them out", async () => {
    const { root, cli, tests, files, pin, models } = await project();
    await pin();
    assert.equal((await cli("generate")).code, 0);
    const made = await files();
    const [first = ""] = made;
    const text = await readFile(join(tests, first), "utf8");
    await writeFile(join(tests, "mine.itf.json"), text);
    // Laid out otherwise, with nothing in it changed.
    await writeFile(join(tests, first), JSON.stringify(JSON.parse(text)));
    assert.match((await cli("generate")).out, /手で置いた 1 本はそのまま/);
    assert.deepEqual((await files()).sort(), [...made, "mine.itf.json"].sort());

    // Fewer now, and what was changed under its old name is somebody's work.
    await writeFile(join(tests, first), text.replace('"Quiet"', '"Ok"'));
    await writeFile(join(root, ".quintael/config.yml"), CONFIG.replace("keep: 30", "keep: 3"));
    await writeFile(join(tests, "suite.json"), '{\n  "model": "x",\n  "tests": {}\n}\n');
    assert.match((await cli("generate", "--seed", "100003")).out, /テスト 3 本.*手で置いた 2 本/);
    assert.equal((await files()).length, 5);
    assert.equal(existsSync(join(tests, "suite.json")), false);
    await rm(join(tests, first));

    // With the model gone, what it made goes and what was made by hand stays.
    await rm(join(models, "seat.qnt"));
    await writeFile(join(root, "bound.json"), "[]");
    await pin();
    assert.equal((await cli("generate")).code, 0);
    assert.deepEqual(await readdir(tests), ["mine.itf.json"]);
  });

  test("a model AEL names nowhere is searched, not taken for settled", async () => {
    const { root, cli } = await project(seat('holder != ""'));
    await writeFile(join(root, "bound.json"), "[]");
    const r = await cli("check");
    assert.equal(r.code, 1);
    assert.match(r.out, /seat\.qnt を verified_by に挙げている要件も性質もありません/);
    assert.match(r.out, /✓ モデル seat\n/);
  });

  test("tests of a model that is gone are taken away, and nothing else is", async () => {
    const { root, cli, tests, pin, models } = await project();
    await pin();
    assert.equal((await cli("generate")).code, 0);
    const other = join(root, ".quintael/testcases/other");
    await mkdir(other);
    await writeFile(join(other, "suite.json"), "{}");
    await rm(join(models, "seat.qnt"));
    await writeFile(join(root, "bound.json"), "[]");
    await pin();
    assert.match((await cli("generate")).out, /testcases\/seat: .*消しました/);
    assert.equal(existsSync(tests), false);
    assert.equal(existsSync(join(other, "suite.json")), true);
  });

  test("a promise no model stands for has a reason told, or is an error", async () => {
    const { root, cli, bind, pin } = await project();
    const promise = (more: object) => ({
      kind: "invariant",
      id: "with_tax",
      verified_by: [],
      ...more,
    });
    for (const more of [{}, { verified_by: [SPEC] }]) {
      await bind(promise(more));
      const none = await cli("check");
      assert.match(none.out, /✗ 要件とモデルの対応\n\s+with_tax を確かめるモデルがありません/);
      assert.equal((await cli("pin")).code, 1);
    }
    await bind(promise({ unverified: [{ reason: "今は破れている" }] }));
    await pin();
    assert.match(
      (await cli("check")).out,
      /✓ 要件とモデルの対応\n\s+モデルで確かめない: with_tax: 今は破れている\n/,
    );
    await bind(promise({ verified_by: [file("test/price.test.ts")] }));
    assert.match(
      (await cli("check")).out,
      /✓ 要件と.*\n.*with_tax: test\/price\.test\.ts で確かめる/,
    );

    // One that is there in part is told too, and so is a requirement's.
    await writeFile(
      join(root, "bound.json"),
      JSON.stringify([{ ...takes(), unverified: [{ reason: "待つ長さは見ていない" }] }]),
    );
    assert.match((await cli("check")).out, /✓ 要件と.*\n\s+.*take_a_seat: 待つ長さは見ていない/);
  });

  test("pin tells what it recorded, not what it is there to settle", async () => {
    const { root, cli } = await project();
    const first = await cli("pin");
    assert.equal(first.code, 0, first.out);
    assert.doesNotMatch(first.out, /✗/);
    assert.match(
      first.out,
      /記録しました:\n\s+\.ael\/seat\.k\n\s+\.quintael\/models\/seat\.qnt\n\n次: .*generate/,
    );
    assert.match((await cli("pin")).out, /変わったものはありません/);
    await writeFile(join(root, ".ael/seat.k"), "a person");
    assert.match((await cli("pin")).out, /記録しました:\n\s+\.ael\/seat\.k\n\n/);
  });

  test("what is said is in English, or in the language that is set", async () => {
    const japanese = /[ぁ-んァ-ヶ一-龠、。（）]/;
    const { root, cli, pin } = await project();
    const config = join(root, ".quintael/config.yml");
    const english = async (text: string, ...args: string[]) => {
      await writeFile(config, CONFIG.replace("language: ja\n", text));
      const r = await cli(...args);
      assert.doesNotMatch(r.out, japanese);
      return r.out;
    };
    assert.match(await english("", "check"), /✗ Not pinned yet\n[\s\S]*Next: .*run quintael pin/);
    // A language there are no words for still says something.
    assert.match(await english("language: fr\nael-language: ja\n", "check"), /✗ Not pinned yet/);
    assert.match(await english("", "pin"), /Recorded:\n/);
    const made = await english("", "generate");
    assert.match(made, /seat: 30 tests \(covering \d+ of the \d+ distinct moves found\)/);
    assert.match(made, /take_a_seat \(someoneWaits\): \d+ tests\n/);
    assert.match(await english("", "check", "--max-steps", "1"), /someoneWaits\) never came about/);
    assert.match(await english("nowhere: 1\n", "check"), /unknown settings: nowhere/);
    assert.match(await english("", "--help"), /check \[model\.\.\.\]/);
    await writeFile(config, CONFIG);
    assert.match((await cli("--help")).out, /要件とモデルを確かめる/);
    assert.match((await cli("chekc")).out, /知らないコマンド: chekc\n/);

    // `init` starts in English, or as told; a language that is set is changed where it is set.
    await rm(config);
    assert.match((await cli("init")).out, /^Created: \.quintael\/config\.yml$/m);
    const start = await readFile(config, "utf8");
    assert.match(start, /^language: en .*\nael-language: en /m);
    assert.doesNotMatch(start, japanese);
    assert.match((await cli("init", "--language", "ja")).out, /already en: change it in/);
    await rm(config);
    assert.match((await cli("init", "--language", "ja")).out, /^作成: \.quintael\/config\.yml$/m);
    assert.match(await readFile(config, "utf8"), /^language: ja .*\nael-language: en /m);
    assert.match((await cli("init")).out, /もう揃っています/);
    await pin();
  });

  test("what was asked for is done to the end, even if nobody reads what is said", async () => {
    const { root, models, bind, pin } = await project();
    await writeFile(join(models, "two.qnt"), seat().replace("module seat", "module two"));
    await bind({
      ...takes(),
      id: "two",
      verified_by: [file(".quintael/models/two.qnt", "someoneWaits"), SPEC],
    });
    await pin();
    const child = spawn(process.execPath, [CLI, "generate"], { cwd: root });
    child.stdout.destroy();
    let wrong = "";
    child.stderr.on("data", (d) => {
      wrong += d;
    });
    const [code] = await once(child, "close");
    assert.deepEqual([code, wrong], [0, ""]);
    for (const model of ["seat", "two"])
      assert.equal((await readdir(join(root, ".quintael/testcases", model))).length, 30);
  });

  test("init leaves what is there as it is", async () => {
    const { root, cli, models } = await project();
    await rm(models, { recursive: true });
    assert.equal((await cli("init")).out.trim(), "作成: .quintael/models/");
    const skill = join(root, ".claude/skills/quintael-ael/SKILL.md");
    assert.equal((await cli("init")).out.trim(), "もう揃っています");
    await writeFile(skill, "mine\n");
    assert.match((await cli("init")).out, /そのまま: .*quintael-ael/);
    assert.equal(await readFile(skill, "utf8"), "mine\n");
    assert.equal((await cli("init", "--renew-skills")).code, 0);
    assert.notEqual(await readFile(skill, "utf8"), "mine\n");

    // One that is as an earlier version put it is made new.
    const placed = join(root, ".quintael/skills.json");
    const sum = createHash("sha256").update("earlier\n").digest("hex");
    await writeFile(skill, "earlier\n");
    await writeFile(
      placed,
      JSON.stringify({
        ...JSON.parse(await readFile(placed, "utf8")),
        ".claude/skills/quintael-ael/SKILL.md": sum,
      }),
    );
    assert.match((await cli("init")).out, /^更新: .*quintael-ael\/SKILL\.md$/m);
    assert.notEqual(await readFile(skill, "utf8"), "earlier\n");
    assert.equal((await cli("init")).out.trim(), "もう揃っています");
  });

  test("what is only in a comment is not taken for code", async () => {
    const { cli } = await project(
      `/* before:\n  import x from "./nowhere"\n  module old {\n*/\n${seat()}`,
    );
    assert.match((await cli("check")).out, /✓ モデル seat\n/);
  });

  test("what Quint asks GitHub carries the token, to GitHub alone, and goes without if refused", async () => {
    const asks = `
      globalThis.fetch = async (url, init) => {
        const auth = new Headers(init?.headers).get("authorization");
        console.log(String(url), auth, new Headers(init?.headers).get("accept"));
        return new Response("", { status: auth === "Bearer bad" ? 401 : 200 });
      };
      await import(${JSON.stringify(new URL("../src/github.ts", import.meta.url).href)});
      for (const url of ["https://api.github.com/a", "https://example.com/b"])
        console.log((await fetch(url, { headers: { Accept: "x" } })).status);`;
    const told = async (token: string) => {
      process.env.GITHUB_TOKEN = token;
      const r = await run(process.execPath, ["--input-type=module", "-e", asks], tmpdir());
      delete process.env.GITHUB_TOKEN;
      return r.out.trim().split("\n");
    };
    const other = ["https://example.com/b null x", "200"];
    assert.deepEqual(await told("good"), [
      "https://api.github.com/a Bearer good x",
      "200",
      ...other,
    ]);
    assert.deepEqual(await told("bad"), [
      "https://api.github.com/a Bearer bad x",
      "https://api.github.com/a null x",
      "200",
      ...other,
    ]);
  });
});
