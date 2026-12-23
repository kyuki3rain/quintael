// 順番待ちの決まり。画面も通信も知らない。時計は外から渡す。

/** 呼ばれてから来るまでに待つ長さ。ちょうどこの長さで時間切れ。 */
export const GRACE = 5 * 60 * 1000;

export class Waitlist {
  #tables;
  #now;
  /** 並んだ順の整理券 { name, number } */
  #queue = [];
  /** 名前 → { name, number, until } */
  #called = new Map();
  /** 名前 → { name, number } */
  #seated = new Map();
  #issued = 0;

  constructor({ tables, now = Date.now }) {
    this.#tables = tables;
    this.#now = now;
  }

  join(name) {
    this.#catchUp();
    if (this.#placeOf(name) !== "away") return "already";
    this.#queue.push({ name, number: ++this.#issued });
    this.#callNext(this.#now());
    return "ok";
  }

  arrive(name) {
    this.#catchUp();
    const place = this.#placeOf(name);
    if (place === "waiting") return "not-yet";
    if (place === "seated") return "already";
    if (place === "away") return "no-ticket";
    const { number } = this.#called.get(name);
    this.#called.delete(name);
    this.#seated.set(name, { name, number });
    return "ok";
  }

  cancel(name) {
    this.#catchUp();
    const place = this.#placeOf(name);
    if (place === "seated") return "too-late";
    if (place === "away") return "no-ticket";
    this.#queue = this.#queue.filter((t) => t.name !== name);
    this.#called.delete(name);
    this.#callNext(this.#now());
    return "ok";
  }

  leave(name) {
    this.#catchUp();
    if (!this.#seated.delete(name)) return "not-seated";
    this.#callNext(this.#now());
    return "ok";
  }

  /** 外から見える今の様子。 */
  look() {
    this.#catchUp();
    return {
      tables: this.#tables,
      now: this.#now(),
      waiting: this.#queue.map((t) => ({ ...t })),
      called: [...this.#called.values()].map((t) => ({ ...t })),
      seated: [...this.#seated.values()].map((t) => ({ ...t })),
    };
  }

  #placeOf(name) {
    if (this.#seated.has(name)) return "seated";
    if (this.#called.has(name)) return "called";
    return this.#queue.some((t) => t.name === name) ? "waiting" : "away";
  }

  #callNext(at) {
    while (this.#queue.length > 0 && this.#called.size + this.#seated.size < this.#tables) {
      const ticket = this.#queue.shift();
      this.#called.set(ticket.name, { ...ticket, until: at + GRACE });
    }
  }

  /** 誰も触らない間に過ぎた時間切れを、起きた順に片付ける。次の人の 5 分は、その時刻から数える。 */
  #catchUp() {
    for (;;) {
      const until = Math.min(...[...this.#called.values()].map((t) => t.until));
      if (until > this.#now()) return;
      for (const t of [...this.#called.values()]) if (t.until === until) this.#called.delete(t.name);
      this.#callNext(until);
    }
  }
}
