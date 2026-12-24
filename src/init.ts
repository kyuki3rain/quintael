import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ael, installAel, removeAel } from "./ael.ts";
import { CONFIG, HOME, loadConfig } from "./config.ts";
import { readyQuint } from "./quint.ts";

const SKILLS = fileURLToPath(new URL("../skills", import.meta.url));

/** The settings as they start out, each with what it is for. */
function start(language: string): string {
  const { settings: of } = say;
  const lines: [string, string][] = [
    [`language: ${language}`, of.language],
    ["ael-language: en", of.ael],
    [`models: ${HOME}/models`, of.models],
    [`testcases: ${HOME}/testcases`, of.testcases],
    ["max-steps: 20", of.steps],
    ["# test-steps: 10", of.testSteps],
    ["max-samples: 20000", of.samples],
    ["seed: 1", of.seed],
    ["n-traces: 1000", of.traces],
    ["keep: 30", of.keep],
  ];
  return [`# ${of.head}`, ...lines.map(([l, what]) => `${l.padEnd(32)}# ${what}`), ""].join("\n");
}

// AEL wants every source file to belong to a part, so a product not split yet is one.
const WHOLE = `import ael
import ael.impl
import ael.ref

ael.Component("product") {
    title = "Product"
    statement = "The whole product, until it is split into parts."
}
impl.Bind(ref.component("product")) { owns = [impl.glob("**")] }
`;

import { say, speak } from "./words/index.ts";

/** What `init` last put in each skill: one that is still that was not touched by hand. */
const PLACED = `${HOME}/skills.json`;
const hash = (text: string) => createHash("sha256").update(text).digest("hex");

/** Sets a repository up. What was written by hand is left as it is, unless a skill is to be `renew`ed. */
export async function init(
  root: string,
  skills: string,
  renew: boolean,
  told?: string,
): Promise<string[]> {
  // What is set already is what counts: a flag is for the first time.
  const set = (await loadConfig(root).catch(() => undefined))?.language;
  const language = told ?? set ?? "en";
  if (!/^[A-Za-z][\w-]*$/.test(language)) throw new Error(say.badLanguage(language));
  if (set !== undefined && told !== undefined && told !== set)
    throw new Error(say.languageSet(CONFIG, set));
  speak(language);
  const said: string[] = [];
  const read = (path: string) => readFile(join(root, path), "utf8").catch(() => undefined);
  const put = async (path: string, text: string) => {
    const now = await read(path);
    if (now === text) return;
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
    said.push(now === undefined ? say.created(path) : say.updated(path));
  };

  // AEL first: where it will not be set up, nothing else is left behind either.
  const installed = await installAel(root);
  if (installed) said.push(say.installed);
  if (!existsSync(join(root, ".ael"))) {
    const r = await ael(root, ["init"]);
    if (r.code !== 0) {
      if (installed) await removeAel(root);
      throw new Error(`${say.notHere}\n${r.out.trim()}`);
    }
    said.push(say.created(".ael/"));
  }
  if (!(await readdir(join(root, ".ael"))).some((f) => f.endsWith(".k")))
    await put(".ael/system.k", WHOLE);
  if (!existsSync(join(root, CONFIG))) await put(CONFIG, start(language));
  // Git keeps no empty directory, so one is made again in a clone. A config that cannot be read is
  // for `check` to tell.
  const models = (await loadConfig(root).catch(() => undefined))?.models;
  if (models !== undefined && !existsSync(join(root, models))) {
    await mkdir(join(root, models), { recursive: true });
    said.push(say.created(`${models}/`));
  }
  if ((await read(`${HOME}/.gitignore`)) === undefined) await put(`${HOME}/.gitignore`, "bin/\n");

  const before = placedIn(await read(PLACED));
  const placed = { ...before };
  for (const name of (await readdir(SKILLS)).sort()) {
    const path = join(skills, name, "SKILL.md");
    const text = await readFile(join(SKILLS, name, "SKILL.md"), "utf8");
    const now = await read(path);
    if (now !== undefined && now !== text && !renew && hash(now) !== before[path]) {
      said.push(say.left(path));
      continue;
    }
    await put(path, text);
    placed[path] = hash(text);
  }
  const text = `${JSON.stringify(placed, null, 2)}\n`;
  if (text !== (await read(PLACED))) await writeFile(join(root, PLACED), text);
  await readyQuint();
  return said;
}

/** One that cannot be read is as good as none: the skills are then taken for touched. */
function placedIn(text = "{}"): Record<string, unknown> {
  try {
    const y: unknown = JSON.parse(text);
    return typeof y === "object" && y !== null ? { ...y } : {};
  } catch {
    return {};
  }
}
