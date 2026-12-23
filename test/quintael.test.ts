import assert from "node:assert/strict";
import { createHash } from "node:crypto";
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
const CONFIG = "max-steps: 5\nmax-samples: 2000\nn-traces: 200\nkeep: 30\n";

// Stands in for AEL, as far as it is used here: `pin` records files, `check` tells those that differ.
const AEL = `#!/usr/bin/env node
const [command] = process.argv.slice(2);
const fs = require("node:fs");
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, "utf8") : undefined);
const bound = JSON.parse(read("bound.json") ?? "[]");
const files = [...new Set(bound.flatMap((b) => b.verified_by.map((v) => v.path)))];
if (command === "init") fs.mkdirSync(".ael");
if (command === "pin") fs.writeFileSync("pins", JSON.stringify(files.map((f) => [f, read(f)])));
if (command === "inspect") console.log(JSON.stringify({ matches: bound.map((b) => ({
  entity: { key: { kind: b.kind, id: b.id }, loc: { file: ".ael/seat.k" } },
  impl_binding: { verified_by: b.verified_by, unverified: b.unverified },
})) }));
if (command === "check") {
  const pins = new Map(JSON.parse(read("pins") ?? "[]"));
  const diagnostics = files.filter((f) => pins.get(f) !== read(f)).map((f) => ({
    severity: "error", rule: "drift/verifier-modified", message: "verifier file \`" + f + "\` changed",
  }));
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
  const init = await cli("init");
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
    const missing = await cli("check");
    assert.equal(missing.code, 1);
    assert.match(
      missing.out,
      /✓ モデル seat[\s\S]*まだありません[\s\S]*次: quintael generate を実行/,
    );

    const made = await cli("generate");
    assert.equal(made.code, 0, made.out);
    assert.match(made.out, /seat: テスト \d+ 本/);
    for (const t of traces(tests)) await play(t, room());
    const wrong = await Promise.allSettled(traces(tests).map((t) => play(t, room(true))));
    assert.ok(wrong.some((r) => r.status === "rejected"));

    const all = async () =>
      Promise.all([...(await files()), "suite.json"].map((f) => readFile(join(tests, f), "utf8")));
    const first = await all();
    assert.equal((await cli("generate")).code, 0);
    assert.deepEqual(await all(), first);

    await writeFile(
      join(root, ".quintael/config.yml"),
      `${CONFIG}test: echo product-ran && exit 3\n`,
    );
    const checked = await cli("check");
    assert.equal(checked.code, 1);
    assert.match(checked.out, /product-ran[\s\S]*✗ 製品[\s\S]*終了コード 3/);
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
    // Short tests do not make the search short, and what no test shows stays told.
    const checked = await cli("check");
    assert.match(
      checked.out,
      /✓ テスト群 seat\n[\s\S]*take_a_seat（someoneWaits）の場面を通るテスト/,
    );
    assert.doesNotMatch((await cli("check", "--all")).out, /someoneWaits）の場面が一度も/);
    await write(`${CONFIG}test-steps: 5\nkeep: 1\n`.replace("keep: 30\n", ""));
    assert.match((await cli("generate")).out, /テスト 1 本/);
  });

  test("a changed model gets tests of its own in place of the old ones", async () => {
    const { cli, models, tests, pin } = await project();
    await pin();
    assert.equal((await cli("generate")).code, 0);
    // Now anyone may leave for the one who holds the seat.
    await writeFile(join(models, "seat.qnt"), seat('holder != ""'));
    assert.match((await cli("check")).out, /今のモデルより古い/);
    await pin();
    const before = await Promise.allSettled(traces(tests).map((t) => play(t, room(true))));
    assert.ok(before.some((r) => r.status === "rejected"));
    assert.equal((await cli("generate")).code, 0);
    for (const t of traces(tests)) await play(t, room(true));
    const checked = await cli("check");
    assert.equal(checked.code, 0, checked.out);
  });

  test("a broken promise is shown as the way there, by the invariant it stands for", async () => {
    const { root, cli, bind } = await project(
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
    assert.match((await cli("check")).out, /own が指す someoneWaits は、invariant someoneWaits =/);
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

  test("a requirement changed alone stays an error until pinned; so does a test changed by hand", async () => {
    const { root, cli, tests, files, pin } = await project();
    await pin();
    assert.equal((await cli("generate")).code, 0);
    assert.equal((await cli("check")).code, 0);
    // What is as it was pinned is not searched again, unless told to.
    assert.match((await cli("check")).out, /✓ モデル seat（変わっていない/);
    assert.match((await cli("check", "--all")).out, /✓ モデル seat\n/);
    assert.match((await cli("check", "seat")).out, /✓ モデル seat\n/);
    // Another way to search is for that once: too short a way never gets there, and the tests stay.
    const short = await cli("check", "--max-steps", "1");
    assert.match(
      short.out,
      /✗ モデル seat\n\s+take_a_seat（someoneWaits）の場面が一度も[\s\S]*✓ テスト群 seat/,
    );
    assert.match(
      (await cli("check", "--seed", "random")).out,
      /^seed: \d+\n[\s\S]*✓ モデル seat\n/,
    );
    assert.match((await cli("check", "--max-samples", "0")).out, /--max-samples は 1 以上/);
    // Settings that would give other tests make those there old.
    await writeFile(
      join(root, ".quintael/config.yml"),
      "max-steps: 4\nmax-samples: 3000\nn-traces: 100\nkeep: 20\n",
    );
    assert.match(
      (await cli("check")).out,
      /✗ テスト群 seat\n.*テスト一本の長さ 5 → 4、n-traces 200 → 100、keep 30 → 20（quintael generate）/,
    );
    assert.equal((await cli("generate")).code, 0);
    assert.equal((await cli("check")).code, 0);
    await writeFile(join(root, ".ael/seat.k"), "a person");
    const changed = await cli("check");
    assert.equal(changed.code, 1);
    assert.match(changed.out, /✗ pin がまだ\n\s+\.ael\/seat\.k（モデル seat は前のまま/);
    await pin();
    assert.equal((await cli("check")).code, 0);
    await rm(join(tests, (await files())[0] ?? ""));
    assert.match((await cli("check")).out, /書き換えられています[\s\S]*次: quintael generate/);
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
    const checked = await cli("check");
    assert.equal(checked.code, 0, checked.out);
    assert.match((await cli("generate")).out, /手で置いた 1 本はそのまま/);
    assert.deepEqual((await files()).sort(), [...made, "mine.itf.json"].sort());

    // As after a merge: a test the other side had made, which the record there does not tell of.
    const record = JSON.parse(await readFile(join(tests, "suite.json"), "utf8"));
    delete record.tests[first];
    await writeFile(join(tests, "suite.json"), JSON.stringify(record));
    assert.match((await cli("check")).out, /✗ テスト群 seat\n\s+前に作ったテストが残っています/);
    await writeFile(join(root, ".quintael/config.yml"), CONFIG.replace("keep: 30", "keep: 3"));
    assert.equal((await cli("generate")).code, 0);
    assert.equal((await files()).length, 4);

    // A value changed is a change, and the file is made again.
    const [other = ""] = (await files()).filter((f) => f !== "mine.itf.json");
    const was = await readFile(join(tests, other), "utf8");
    await writeFile(join(tests, other), was.replace('"Quiet"', '"Ok"'));
    assert.match((await cli("check")).out, /✗ テスト群 seat\n\s+.*書き換えられています/);
    assert.equal((await cli("generate")).code, 0);
    assert.equal(await readFile(join(tests, other), "utf8"), was);

    // With the model gone, what it made goes and what was made by hand stays.
    await rm(join(models, "seat.qnt"));
    await writeFile(join(root, "bound.json"), "[]");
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

  test("tests of a model that is gone are told and taken away; a record cut short is made again", async () => {
    const { root, cli, tests, pin, models, bind } = await project();
    await pin();
    assert.equal((await cli("generate")).code, 0);
    assert.match((await cli("check")).out, /次: .*製品で流れていません/);
    await writeFile(join(tests, "suite.json"), "<<<<<<< HEAD\n");
    assert.match((await cli("check")).out, /✗ テスト群 seat\n.*読めません[\s\S]*quintael generate/);
    assert.equal((await cli("generate")).code, 0);

    // Nor is what only looks like ours touched.
    const other = join(root, ".quintael/testcases/other");
    await mkdir(other);
    await writeFile(join(other, "suite.json"), "{}");
    await rm(join(models, "seat.qnt"));
    await writeFile(join(root, ".quintael/config.yml"), "");
    await bind();
    await writeFile(join(root, "bound.json"), "[]");
    const left = await cli("check");
    assert.equal(left.code, 1);
    assert.match(left.out, /✗ モデルがもう無いテスト群\n\s+\.quintael\/testcases\/seat（/);
    assert.match((await cli("generate")).out, /testcases\/seat: .*消しました/);
    assert.equal(existsSync(tests), false);
    assert.equal(existsSync(join(other, "suite.json")), true);
    assert.equal((await cli("check")).code, 0);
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

  test("pin tells what it recorded, not what it is there to settle; a product can wait", async () => {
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

    assert.equal((await cli("generate")).code, 0);
    await writeFile(
      join(root, ".quintael/config.yml"),
      `${CONFIG}test: echo product-ran && exit 3\n`,
    );
    assert.equal((await cli("check")).code, 1);
    const without = await cli("check", "--no-test");
    assert.equal(without.code, 0, without.out);
    assert.match(without.out, /製品は流していません/);
    assert.doesNotMatch(without.out, /product-ran|次:/);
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
