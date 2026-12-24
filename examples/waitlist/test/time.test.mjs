// モデルに入らない、時間の長さの決まり。
import assert from "node:assert/strict";
import { test } from "node:test";
import { GRACE, Waitlist } from "../src/waitlist.mjs";

const names = (tickets) => tickets.map((t) => t.name);
function open(tables) {
  const clock = { now: 0 };
  return { clock, shop: new Waitlist({ tables, now: () => clock.now }) };
}

test("5 分たつ前なら席に着け、ちょうど 5 分で時間切れになる", () => {
  for (const [at, result] of [
    [GRACE - 1, "ok"],
    [GRACE, "no-ticket"],
  ]) {
    const { clock, shop } = open(1);
    shop.join("a");
    clock.now = at;
    assert.equal(shop.arrive("a"), result);
  }
});

test("誰も触らなくても、次の人の 5 分は前の人が時間切れになった時刻から数える", () => {
  const { clock, shop } = open(1);
  for (const name of ["a", "b", "c"]) shop.join(name);
  clock.now = GRACE * 2 + 1000;
  const { called, waiting } = shop.look();
  assert.deepEqual(called, [{ name: "c", number: 3, until: GRACE * 3 }]);
  assert.deepEqual(waiting, []);
});

test("別々に呼ばれた人は、別々に時間切れになる", () => {
  const { clock, shop } = open(2);
  shop.join("a");
  clock.now = 1000;
  for (const name of ["b", "c"]) shop.join(name);
  clock.now = GRACE;
  assert.deepEqual(names(shop.look().called), ["b", "c"]);
});

// テストケースのつなぎは操作のたびに様子を見るので、そこで片付く。見ずに操作しても同じでなければならない。
test("様子を見なくても、時間切れを片付けてから受け付ける", () => {
  for (const [operation, name, result] of [
    ["join", "a", "ok"],
    ["cancel", "a", "no-ticket"],
    ["arrive", "b", "ok"],
  ]) {
    const { clock, shop } = open(1);
    for (const who of ["a", "b"]) shop.join(who);
    clock.now = GRACE;
    assert.equal(shop[operation](name), result, operation);
  }
});

test("誰かが帰ったときも、先に時間切れになった席の分は、その時刻から数える", () => {
  const { clock, shop } = open(2);
  for (const name of ["a", "b", "c", "d"]) shop.join(name);
  shop.arrive("a");
  clock.now = GRACE + 1000;
  shop.leave("a");
  assert.deepEqual(shop.look().called, [
    { name: "c", number: 3, until: GRACE * 2 },
    { name: "d", number: 4, until: GRACE * 2 + 1000 },
  ]);
});
