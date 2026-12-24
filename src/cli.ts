#!/usr/bin/env node
import { randomInt } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { checkModel, labelOf, nextStep, type Outcome } from "./check.ts";
import { CONFIG, loadConfig, loadModels, QUINT, TEST_STEPS } from "./config.ts";
import { drive } from "./drive.ts";
import { generate } from "./generate.ts";
import { init } from "./init.ts";
import { checkSpec, pin } from "./spec.ts";
import { clear, hasTests, others, suiteDir, writeSuite } from "./suite.ts";

const USAGE = `quintael <command>

  init [--skills <場所>] [--renew-skills]   AEL とスキルと設定を置く（手で直したものは書き換えない）
  check [モデル…] [--all]                   要件とモデルを確かめる（書き換えない）
  pin                                       要件・対応・モデルの穴が無ければ、今の内容で決まりと記録する（ael pin）
  generate [モデル…]                        モデルからテストを作る（前に作ったものは置き換える）

  --skills           スキルの場所（省くと .claude/skills）
  --renew-skills     手で直したスキルも、新しいもので上書きする
  --all              変わっていないモデルも、もう一度調べる（CI 向け）
  --max-steps <数>   check で、一つの手順の長さを設定の代わりに使う
  --max-samples <数> check で、試す手順の数を設定の代わりに使う
  --seed <数>        設定の seed の代わりに使う。random なら毎回変え、使った種を出す
                     （check にこの三つのどれかを付けると、変わっていないモデルも調べる）`;

/** The nearest directory above that Quintael is set up in. */
function rootOf(from: string): string {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    if (existsSync(join(dir, CONFIG))) return dir;
    if (dir === dirname(dir)) throw new Error(`${CONFIG} がありません（quintael init）`);
  }
}

/** What has to be right before it can be pinned. */
const STOPS_PIN: Outcome["step"][] = ["spec", "model"];

const KNOWS: Record<string, string[]> = {
  init: ["skills", "renew-skills"],
  check: ["all", "max-steps", "max-samples", "seed"],
  pin: ["seed"],
  generate: ["seed"],
};

async function main(argv: string[]): Promise<number> {
  const [command = "help", ...rest] = argv;
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      skills: { type: "string" },
      "renew-skills": { type: "boolean" },
      all: { type: "boolean" },
      "max-steps": { type: "string" },
      "max-samples": { type: "string" },
      seed: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help || ["help", "--help", "-h"].includes(command)) {
    console.log(USAGE);
    return 0;
  }
  const known = KNOWS[command];
  if (!known) throw new Error(`知らないコマンド: ${command}\n\n${USAGE}`);
  const odd = Object.keys(values).find((k) => !known.includes(k));
  if (odd) throw new Error(`${command} に --${odd} はありません`);
  if (!["check", "generate"].includes(command) && positionals.length > 0)
    throw new Error(`${command} に引数はありません: ${positionals.join(" ")}`);

  if (command === "init") {
    const said = await init(
      process.cwd(),
      values.skills ?? ".claude/skills",
      values["renew-skills"] ?? false,
    );
    console.log(said.join("\n") || "もう揃っています");
    return 0;
  }

  const config = await loadConfig(rootOf(process.cwd()));
  if (values.seed !== undefined && !/^(\d{1,15}|random)$/.test(values.seed))
    throw new Error(`--seed は数か random です: ${values.seed}`);
  const told =
    values.seed === undefined
      ? config.seed
      : values.seed === "random"
        ? "random"
        : Number(values.seed);
  const effort: { steps?: number; samples?: number } = {};
  for (const key of ["steps", "samples"] as const) {
    const v = values[QUINT[key]];
    if (v === undefined) continue;
    if (!/^[1-9]\d{0,8}$/.test(v)) throw new Error(`--${QUINT[key]} は 1 以上の整数です: ${v}`);
    effort[key] = Number(v);
  }
  // What was asked to be searched in another way is searched, changed or not.
  const again =
    values.all ||
    positionals.length > 0 ||
    (command === "check" &&
      [values["max-steps"], values["max-samples"], values.seed].some((v) => v));
  const seed = told === "random" ? randomInt(2 ** 31) : told;
  if (told === "random") console.log(`seed: ${seed}`);
  const models = await loadModels(config);
  const missing = positionals.find((p) => !models.some((m) => m.name === p));
  if (missing) throw new Error(`モデル ${missing} がありません`);
  const chosen = positionals.length ? models.filter((m) => positionals.includes(m.name)) : models;

  const tell = (o: Outcome) => {
    console.log([`${o.ok ? "✓" : "✗"} ${o.what}`, ...o.detail.map((d) => `    ${d}`)].join("\n"));
  };
  if (command === "generate") {
    if (chosen.length === 0) console.log(`${config.models} にモデルがありません`);
    // Tests are made of what is settled: what AEL agrees with, and is pinned.
    const { outcomes, shown } = await checkSpec(config, models);
    const open = outcomes.filter((o) => !o.ok);
    if (open.length > 0) {
      open.forEach(tell);
      console.log(
        "\n次: 仕様がまだ固まっていません。quintael check を実行し、その案内に従ってください",
      );
      return 1;
    }
    for (const model of chosen) {
      if (!hasTests(model)) {
        console.log(`${model.name}: ほかのモデルを組み合わせたものなので、テストは作りません`);
        continue;
      }
      const made = await generate(await drive(model), seed);
      const { made: n, byHand } = await writeSuite(suiteDir(config, model), made.traces);
      console.log(
        `${model.name}: テスト ${n} 本（探した中の ${made.seen} 通りの動きのうち ${made.kept} を通る）${byHand > 0 ? `。ほかに、手で置いた ${byHand} 本はそのまま` : ""}`,
      );
      for (const { name, seen, kept } of made.scenes) {
        const why =
          kept > 0
            ? ""
            : seen > 0
              ? "  ← keep を増やしてください"
              : `  ← 作った手順に一度も出てきません。${QUINT.traces} か、テスト一本の長さ（${TEST_STEPS}。省くと ${QUINT.steps}）を増やしてください`;
        console.log(`    ${labelOf(shown?.get(model.name) ?? [], name).trim()}: ${kept} 本${why}`);
      }
    }
    for (const dir of positionals.length > 0 ? [] : await others(config, models)) {
      const n = await clear(dir);
      if (n > 0)
        console.log(
          `${relative(config.root, dir)}: モデルがもう無いので、作ったテスト ${n} 本を消しました`,
        );
    }
    if (chosen.length > 0)
      console.log(`\n${config.testcases} に置きました。製品のテストから読んで流してください`);
    return 0;
  }

  const outcomes: Outcome[] = [];
  const add = (o: Outcome) => {
    // That it is not pinned is what this settles.
    if (command !== "pin" || STOPS_PIN.includes(o.step)) tell(o);
    outcomes.push(o);
  };
  const { outcomes: said, shown, settled, pending } = await checkSpec(config, models);
  said.forEach(add);
  // What the models must hold is read from it, so without it there is nothing to go on with.
  for (const model of shown ? chosen : [])
    for (const o of await checkModel(
      model,
      shown?.get(model.name) ?? [],
      seed,
      !again && settled.has(model.name),
      effort,
    ))
      add(o);
  if (command === "pin") {
    if (outcomes.some((o) => !o.ok && STOPS_PIN.includes(o.step))) {
      console.log(`\n記録しませんでした。\n次: ${nextStep(outcomes, true)}`);
      return 1;
    }
    await pin(config.root);
    const what = pending.length > 0 ? ["記録しました:", ...pending] : ["変わったものはありません"];
    console.log(`\n${what.join("\n    ")}\n\n次: quintael generate を実行してください`);
    return 0;
  }
  const next = nextStep(outcomes, models.length > 0);
  if (next) console.log(`\n次: ${next}`);
  return outcomes.every((o) => o.ok) ? 0 : 1;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (e: unknown) => {
    console.error(`quintael: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  },
);
