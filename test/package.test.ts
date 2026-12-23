import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { run } from "../src/ael.ts";

const HERE = fileURLToPath(new URL("..", import.meta.url));

// As someone who starts with it would: the package as it is given out, and the real AEL.
test("the package, once installed, checks and pins the example", async () => {
  const root = await mkdtemp(join(tmpdir(), "quintael-package-"));
  const told = async (command: string, args: string[], cwd = root) => {
    const r = await run(command, args, cwd);
    assert.equal(r.code, 0, `${command} ${args.join(" ")}\n${r.out}`);
    return r.out;
  };
  await told("npm", ["pack", "--pack-destination", root], HERE);
  const pack = (await readdir(root)).find((f) => f.endsWith(".tgz")) ?? "";
  await writeFile(join(root, "package.json"), '{ "private": true }\n');
  await writeFile(join(root, ".gitignore"), "node_modules\n*.tgz\n");
  await told("git", ["init", "-q"]);
  await told("npm", ["install", "--no-audit", "--no-fund", "-D", `./${pack}`]);

  assert.match(await told("npx", ["quintael", "init"]), /導入: AEL[\s\S]*作成: \.ael\/system\.k/);
  await mkdir(join(root, ".quintael/models"));
  const examples = join(HERE, "examples");
  await cp(join(examples, "stock.qnt"), join(root, ".quintael/models/stock.qnt"));
  await cp(join(examples, "stock.k"), join(root, ".ael/stock.k"));

  assert.match(
    await told("npx", ["quintael", "pin"]),
    /✓ 要件（AEL）\n✓ 要件とモデルの対応\n[\s\S]*✓ モデル stock\n[\s\S]*wrote \.ael\/ael\.pins/,
  );
  const { code, out } = await run("npx", ["quintael", "check"], root);
  assert.equal(code, 1, out);
  assert.match(out, /✓ pin\n[\s\S]*次: quintael generate を実行/);

  // AEL will not have a second one inside the first; nothing of ours is left there either.
  const inside = join(root, "inside");
  await mkdir(inside);
  const refused = await run("npx", ["quintael", "init"], inside);
  assert.equal(refused.code, 1, refused.out);
  assert.match(refused.out, /何も置いていません[\s\S]*existing workspace/);
  assert.deepEqual(await readdir(inside), []);
});
