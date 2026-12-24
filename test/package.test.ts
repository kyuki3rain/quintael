import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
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

  assert.match(
    await told("npx", ["quintael", "init"]),
    /Installed: AEL[\s\S]*Created: \.ael\/system\.k/,
  );
  const examples = join(HERE, "examples");
  await cp(join(examples, "stock.qnt"), join(root, ".quintael/models/stock.qnt"));
  await cp(join(examples, "stock.k"), join(root, ".ael/stock.k"));

  assert.match(
    await told("npx", ["quintael", "pin"]),
    /✓ Requirements \(AEL\)\n✓ Links between requirements and models\n[\s\S]*✓ Model stock\n\nRecorded:\n {4}\.ael\/stock\.k\n {4}\.quintael\/models\/stock\.qnt\n\nNext: /,
  );
  assert.match(await told("npx", ["quintael", "check"]), /✓ pin\n/);

  // What the skills show to be copied is right as it stands.
  const shown = async (skill: string, from: string) => {
    const text = await readFile(join(root, `.claude/skills/${skill}/SKILL.md`), "utf8");
    const block = [...text.matchAll(/^```\w+\n([\s\S]*?)^```$/gm)].find((m) =>
      m[1]?.startsWith(from),
    );
    assert.ok(block?.[1], `${skill} has no sample ${from}`);
    return block[1];
  };
  await writeFile(join(root, ".ael/seat.k"), await shown("quintael-ael", "# .ael/seat.k"));
  await writeFile(
    join(root, ".quintael/models/seat.qnt"),
    await shown("quintael-quint", "module seat"),
  );
  assert.match(
    await told("npx", ["quintael", "pin"]),
    /Not verified by a model: short_name: [\s\S]*✓ Model seat\n[\s\S]*Recorded:/,
  );
  assert.match(
    await told("npx", ["quintael", "generate"]),
    /seat: \d+ tests[\s\S]*take_a_seat \(someoneWaits\): [1-9]/,
  );
  assert.equal((await run("npx", ["quintael", "check"], root)).code, 0);

  // AEL will not have a second one inside the first; nothing of ours is left there either.
  const inside = join(root, "inside");
  await mkdir(inside);
  const refused = await run("npx", ["quintael", "init"], inside);
  assert.equal(refused.code, 1, refused.out);
  assert.match(refused.out, /nothing was put in place[\s\S]*existing workspace/);
  assert.deepEqual(await readdir(inside), []);
});
