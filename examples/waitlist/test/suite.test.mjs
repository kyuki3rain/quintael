// Quintael が作ったテストケースを、HTTP の外から製品に流す。
import assert from "node:assert/strict";
import { once } from "node:events";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { play, traces } from "../../replay.mjs";
import { serve } from "../src/server.mjs";
import { GRACE, Waitlist } from "../src/waitlist.mjs";

const TABLES = 2; // モデルの TABLES と同じ
const SAID = {
  ok: "Ok",
  already: "Already",
  "not-yet": "NotYet",
  "no-ticket": "NoTicket",
  "too-late": "TooLate",
  "not-seated": "NotSeated",
};

let now = 0;
let shop;
/** 名前 → 最後に見た整理券の番号。帰った人の番号は画面から消えるので、ここで覚えておく。 */
let numbers;
const server = serve({
  look: () => shop.look(),
  join: (name) => shop.join(name),
  arrive: (name) => shop.arrive(name),
  cancel: (name) => shop.cancel(name),
  leave: (name) => shop.leave(name),
}).listen(0, "127.0.0.1");
await once(server, "listening");
after(() => server.close());
const url = `http://127.0.0.1:${server.address().port}/api`;

/** 画面に見えるものを、モデルの変数の名前で。 */
async function seen() {
  const { waiting, called, seated } = await (await fetch(url)).json();
  const names = (tickets) => tickets.map((t) => t.name);
  for (const t of [...waiting, ...called, ...seated]) numbers.set(t.name, t.number);
  return {
    queue: names(waiting),
    called: new Set(names(called)),
    seated: new Set(names(seated)),
    numbers: new Map(numbers),
  };
}

const ask = (operation) => async ({ who }) => {
  const response = await fetch(`${url}/${operation}`, {
    method: "POST",
    body: JSON.stringify({ name: who }),
  });
  const { result } = await response.json();
  return { ...(await seen()), last: { result: SAID[result] } };
};

const operations = {
  init: () => {
    shop = new Waitlist({ tables: TABLES, now: () => now });
    numbers = new Map(["a", "b", "c", "d"].map((name) => [name, 0])); // モデルの PEOPLE と同じ
    return seen();
  },
  join: ask("join"),
  arrive: ask("arrive"),
  cancel: ask("cancel"),
  leave: ask("leave"),
  wait: () => {
    now += GRACE / 2; // モデルの wait は 2 分 30 秒
    return seen();
  },
};

const suite = traces(fileURLToPath(new URL("../.quintael/testcases/waitlist", import.meta.url)));
test("テストケースがある", () => assert.ok(suite.length > 0));
for (const trace of suite) test(trace.name, () => play(trace, operations));
