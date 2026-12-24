// A model of settled requirements. Any operation can happen at any time: time can run out while a page is open.
module stock {
  type Status = Nothing | Held | Paid
  type Op = Start | Order | Pay | Cancel | Wait
  type Result = Quiet | Ok | SoldOut | Already | Gone | TooLate
  pure val USERS = Set("a", "b", "c")
  pure val STOCK = 2
  var free: int
  var orders: str -> Status
  var last: { op: Op, user: str, result: Result }

  action becomes(o: Op, u: str, r: Result, f: int, s: Status): bool = all {
    free' = f, orders' = orders.set(u, s), last' = { op: o, user: u, result: r },
  }
  action init = all {
    free' = STOCK, orders' = USERS.mapBy(_ => Nothing), last' = { op: Start, user: "", result: Quiet },
  }
  action order(u: str): bool =
    if (orders.get(u) == Held) becomes(Order, u, Ok, free, Held)
    else if (orders.get(u) == Paid) becomes(Order, u, Already, free, Paid)
    else if (free > 0) becomes(Order, u, Ok, free - 1, Held)
    else becomes(Order, u, SoldOut, free, Nothing)
  action pay(u: str): bool =
    if (orders.get(u) == Held) becomes(Pay, u, Ok, free, Paid)
    else if (orders.get(u) == Paid) becomes(Pay, u, Already, free, Paid)
    else becomes(Pay, u, Gone, free, Nothing)
  action cancel(u: str): bool =
    if (orders.get(u) == Held) becomes(Cancel, u, Ok, free + 1, Nothing)
    else if (orders.get(u) == Paid) becomes(Cancel, u, TooLate, free, Paid)
    else becomes(Cancel, u, Gone, free, Nothing)
  // 15 minutes pass
  action wait = all {
    free' = free + USERS.filter(u => orders.get(u) == Held).size(),
    orders' = USERS.mapBy(u => if (orders.get(u) == Held) Nothing else orders.get(u)),
    last' = { op: Wait, user: "", result: Quiet },
  }
  action step = { nondet u = USERS.oneOf() any { order(u), pay(u), cancel(u), wait } }


  def count(s: Status): int = USERS.filter(u => orders.get(u) == s).size()
  // Items neither vanish nor appear
  invariant stockAddsUp = free + count(Held) + count(Paid) == STOCK
  // No more are sold than there were
  invariant neverOversold = count(Paid) <= STOCK and free >= 0
  // Buying takes holding
  invariant payNeedsHold = (last.op == Pay and last.result == Ok) implies orders.get(last.user) == Paid
  // Scenes that must come about at least once
  observation soldOut = last.result == SoldOut
  observation tooLate = last.result == TooLate
}
