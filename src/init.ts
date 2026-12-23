import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ael, installAel, removeAel } from "./ael.ts";
import { CONFIG, HOME, loadConfig } from "./config.ts";
import { readyQuint } from "./quint.ts";

const SKILLS = fileURLToPath(new URL("../skills", import.meta.url));

const START = `# Quintael の設定。max-steps、max-samples、seed、n-traces は quint run の同じ名前のオプション
models: ${HOME}/models    # Quint のモデル（名前.qnt）
testcases: ${HOME}/testcases  # generate が作るテスト群
max-steps: 20              # 一つの手順の長さ（check が探す深さ）
# test-steps: 10           # generate が作るテスト一本の長さ。省くと max-steps
max-samples: 20000         # 試す手順の数
seed: 1                    # 手順を探す乱数の種。random にすると毎回変わる
n-traces: 1000             # generate が試しに作る手順の数（モデルごと）
keep: 30                   # その中から、テスト群に残す数
# test: npm test           # check の最後に流すコマンド
`;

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

/** What `init` last put in each skill: one that is still that was not touched by hand. */
const PLACED = `${HOME}/skills.json`;
const hash = (text: string) => createHash("sha256").update(text).digest("hex");

/** Sets a repository up. What was written by hand is left as it is, unless a skill is to be `renew`ed. */
export async function init(root: string, skills: string, renew: boolean): Promise<string[]> {
  const said: string[] = [];
  const read = (path: string) => readFile(join(root, path), "utf8").catch(() => undefined);
  const put = async (path: string, text: string) => {
    const now = await read(path);
    if (now === text) return;
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
    said.push(`${now === undefined ? "作成" : "更新"}: ${path}`);
  };

  // AEL first: where it will not be set up, nothing else is left behind either.
  const installed = await installAel(root);
  if (installed) said.push("導入: AEL");
  if (!existsSync(join(root, ".ael"))) {
    const r = await ael(root, ["init"]);
    if (r.code !== 0) {
      if (installed) await removeAel(root);
      throw new Error(`ここには導入できません。何も置いていません。AEL の答え:\n${r.out.trim()}`);
    }
    said.push("作成: .ael/");
  }
  if (!(await readdir(join(root, ".ael"))).some((f) => f.endsWith(".k")))
    await put(".ael/system.k", WHOLE);
  if (!existsSync(join(root, CONFIG))) await put(CONFIG, START);
  // Git keeps no empty directory, so one is made again in a clone. A config that cannot be read is
  // for `check` to tell.
  const models = (await loadConfig(root).catch(() => undefined))?.models;
  if (models !== undefined && !existsSync(join(root, models))) {
    await mkdir(join(root, models), { recursive: true });
    said.push(`作成: ${models}/`);
  }
  if ((await read(`${HOME}/.gitignore`)) === undefined) await put(`${HOME}/.gitignore`, "bin/\n");

  const before = placedIn(await read(PLACED));
  const placed = { ...before };
  for (const name of (await readdir(SKILLS)).sort()) {
    const path = join(skills, name, "SKILL.md");
    const text = await readFile(join(SKILLS, name, "SKILL.md"), "utf8");
    const now = await read(path);
    if (now !== undefined && now !== text && !renew && hash(now) !== before[path]) {
      said.push(`そのまま: ${path}（手で直したもののようです。新しくするなら --renew-skills）`);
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
