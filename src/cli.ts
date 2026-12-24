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
import { say } from "./words/index.ts";

/** The nearest directory above that Quintael is set up in. */
function rootOf(from: string): string {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    if (existsSync(join(dir, CONFIG))) return dir;
    if (dir === dirname(dir)) throw new Error(say.noConfig(CONFIG));
  }
}

/** What has to be right before it can be pinned. */
const STOPS_PIN: Outcome["step"][] = ["spec", "model"];

const KNOWS: Record<string, string[]> = {
  init: ["language", "skills", "renew-skills"],
  check: ["all", "max-steps", "max-samples", "seed"],
  pin: ["seed"],
  generate: ["seed"],
};

async function main(argv: string[]): Promise<number> {
  // What is told before the settings are needed is in their language, too. If something is wrong with
  // them, that is told once they are.
  await (async () => loadConfig(rootOf(process.cwd())))().catch(() => {});
  const [command = "help", ...rest] = argv;
  const { values, positionals } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      language: { type: "string" },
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
    console.log(say.usage);
    return 0;
  }
  const known = KNOWS[command];
  if (!known) throw new Error(`${say.unknownCommand(command)}\n\n${say.usage}`);
  const odd = Object.keys(values).find((k) => !known.includes(k));
  if (odd) throw new Error(say.unknownFlag(command, odd));
  if (!["check", "generate"].includes(command) && positionals.length > 0)
    throw new Error(say.noArguments(command, positionals.join(" ")));

  if (command === "init") {
    const said = await init(
      process.cwd(),
      values.skills ?? ".claude/skills",
      values["renew-skills"] ?? false,
      values.language,
    );
    console.log(said.join("\n") || say.allThere);
    return 0;
  }

  const config = await loadConfig(rootOf(process.cwd()));
  if (values.seed !== undefined && !/^(\d{1,15}|random)$/.test(values.seed))
    throw new Error(say.badSeed(values.seed));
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
    if (!/^[1-9]\d{0,8}$/.test(v)) throw new Error(say.badCount(QUINT[key], v));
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
  if (missing) throw new Error(say.noModel(missing));
  const chosen = positionals.length ? models.filter((m) => positionals.includes(m.name)) : models;

  const tell = (o: Outcome) => {
    console.log([`${o.ok ? "✓" : "✗"} ${o.what}`, ...o.detail.map((d) => `    ${d}`)].join("\n"));
  };
  if (command === "generate") {
    if (chosen.length === 0) console.log(say.noModels(config.models));
    // Tests are made of what is settled: what AEL agrees with, and is pinned.
    const { outcomes, shown } = await checkSpec(config, models);
    const open = outcomes.filter((o) => !o.ok);
    if (open.length > 0) {
      open.forEach(tell);
      console.log(`\n${say.next(say.notSettled)}`);
      return 1;
    }
    for (const model of chosen) {
      if (!hasTests(model)) {
        console.log(say.noTestsOfOthers(model.name));
        continue;
      }
      const made = await generate(await drive(model), seed);
      const { made: n, byHand } = await writeSuite(suiteDir(config, model), made.traces);
      console.log(say.made(model.name, n, made.seen, made.kept, byHand));
      for (const { name, seen, kept } of made.scenes) {
        const why =
          kept > 0
            ? ""
            : seen > 0
              ? say.raiseKeep
              : say.neverMade(QUINT.traces, TEST_STEPS, QUINT.steps);
        console.log(`    ${say.scene(labelOf(shown?.get(model.name) ?? [], name), kept, why)}`);
      }
    }
    for (const dir of positionals.length > 0 ? [] : await others(config, models)) {
      const n = await clear(dir);
      if (n > 0) console.log(say.cleared(relative(config.root, dir), n));
    }
    if (chosen.length > 0) console.log(`\n${say.placed(config.testcases)}`);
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
      console.log(`\n${say.notRecorded}\n${say.next(nextStep(outcomes, true) ?? "")}`);
      return 1;
    }
    await pin(config.root);
    const what = pending.length > 0 ? [say.recorded, ...pending] : [say.nothingNew];
    console.log(`\n${what.join("\n    ")}\n\n${say.next(say.runGenerate)}`);
    return 0;
  }
  const next = nextStep(outcomes, models.length > 0);
  if (next) console.log(`\n${say.next(next)}`);
  return outcomes.every((o) => o.ok) ? 0 : 1;
}

// Whoever reads this may stop early, as `head` does. What was asked for is still done to the end.
for (const out of [process.stdout, process.stderr])
  out.on("error", (e: NodeJS.ErrnoException) => {
    if (e.code !== "EPIPE") throw e;
  });

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (e: unknown) => {
    console.error(`quintael: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  },
);
