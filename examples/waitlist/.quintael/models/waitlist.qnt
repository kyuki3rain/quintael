// お店の順番待ち。要件は .ael/waitlist.k
module waitlist {
  type Place = Away | Waiting | Called | Seated
  type Op = Open | Join | Arrive | Cancel | Leave | Wait
  type Result = Quiet | Ok | Already | NotYet | NoTicket | TooLate | NotSeated
  // 席は 2 つ。二人が席を占めても、列に二人残って順番を争える人数にする
  pure val PEOPLE = Set("a", "b", "c", "d")
  pure val TABLES = 2

  var queue: List[str]
  var called: Set[str]
  var seated: Set[str]
  // 呼ばれてから 2 分 30 秒たった人。期限は人ごとなので、一斉には切れない
  var halfway: Set[str]
  // 最後の整理券が時間切れになった人
  var expired: Set[str]
  // 最後に取った整理券の番号。0 はまだ無い
  var numbers: str -> int
  var issued: int
  // calls は、この操作で呼ばれた人。had は、操作の前の本人の番号。wasCalled と wasSeated は、操作の前の様子
  var last: {
    op: Op, who: str, result: Result, calls: Set[str],
    had: int, wasCalled: Set[str], wasSeated: Set[str],
  }

  def placeOf(who: str): Place =
    if (seated.contains(who)) Seated
    else if (called.contains(who)) Called
    else if (queue.indices().exists(i => queue[i] == who)) Waiting
    else Away
  pure def members(l: List[str]): Set[str] = l.indices().map(i => l[i])
  pure def least(a: int, b: int): int = if (a < b) a else b

  // 操作のあとの列、呼ばれている人、席の人から、空いた分だけ先頭を呼ぶ
  action settle(o: Op, u: str, r: Result, q: List[str], c: Set[str], s: Set[str], h: Set[str]): bool = {
    val n = least(TABLES - c.size() - s.size(), q.length())
    val invited = members(q.slice(0, n))
    all {
      queue' = q.slice(n, q.length()),
      called' = c.union(invited),
      seated' = s,
      halfway' = h.intersect(c),
      last' = {
        op: o, who: u, result: r, calls: invited,
        had: if (PEOPLE.contains(u)) numbers.get(u) else 0, wasCalled: called, wasSeated: seated,
      },
    }
  }
  action sameTickets = all { numbers' = numbers, issued' = issued, expired' = expired }
  action refuse(o: Op, u: str, r: Result): bool =
    all { settle(o, u, r, queue, called, seated, halfway), sameTickets }

  action init = all {
    queue' = [], called' = Set(), seated' = Set(), halfway' = Set(), expired' = Set(),
    numbers' = PEOPLE.mapBy(_ => 0), issued' = 0,
    last' = { op: Open, who: "", result: Quiet, calls: Set(), had: 0, wasCalled: Set(), wasSeated: Set() },
  }
  action join(who: str): bool =
    if (placeOf(who) != Away) refuse(Join, who, Already)
    else all {
      settle(Join, who, Ok, queue.append(who), called, seated, halfway),
      numbers' = numbers.set(who, issued + 1), issued' = issued + 1,
      expired' = expired.exclude(Set(who)),
    }
  action arrive(who: str): bool =
    if (placeOf(who) == Called) all {
      settle(Arrive, who, Ok, queue, called.exclude(Set(who)), seated.union(Set(who)), halfway),
      sameTickets,
    }
    else if (placeOf(who) == Waiting) refuse(Arrive, who, NotYet)
    else if (placeOf(who) == Seated) refuse(Arrive, who, Already)
    else refuse(Arrive, who, NoTicket)
  action cancel(who: str): bool =
    if (placeOf(who) == Seated) refuse(Cancel, who, TooLate)
    else if (placeOf(who) == Away) refuse(Cancel, who, NoTicket)
    else all {
      settle(Cancel, who, Ok, queue.select(x => x != who), called.exclude(Set(who)), seated, halfway),
      sameTickets,
    }
  action leave(who: str): bool =
    if (placeOf(who) == Seated) all {
      settle(Leave, who, Ok, queue, called, seated.exclude(Set(who)), halfway), sameTickets,
    }
    else refuse(Leave, who, NotSeated)
  // 2 分 30 秒たつ。二度目を迎えた人（ちょうど 5 分）は時間切れになり、次の人が呼ばれる
  action wait = all {
    settle(Wait, "", Quiet, queue, called.exclude(halfway), seated, called),
    numbers' = numbers, issued' = issued, expired' = expired.union(halfway),
  }

  action step = {
    nondet who = PEOPLE.oneOf()
    any { join(who), arrive(who), cancel(who), leave(who), wait }
  }

  // いつも成り立つ約束
  invariant neverOverfull = called.size() + seated.size() <= TABLES
  invariant noIdleTable = queue.length() > 0 implies called.size() + seated.size() == TABLES
  invariant inOrder = called.union(seated).forall(x =>
    members(queue).forall(y => numbers.get(x) < numbers.get(y)))
  invariant onePlaceEach = and {
    members(queue).size() == queue.length(),
    called.intersect(seated) == Set(),
    members(queue).intersect(called.union(seated)) == Set(),
  }
  invariant seatNeedsCall = seated.exclude(last.wasSeated).subseteq(last.wasCalled)

  // 一度は起きるはずの場面
  observation alreadyInside = last.op == Join and last.result == Already
  observation lineUpAgain = last.op == Join and last.result == Ok and last.had > 0
  observation calledAtOnce = last.op == Join and last.calls.contains(last.who)
  observation hasToWait = last.op == Join and last.result == Ok and last.calls == Set()
  observation takesSeat = last.op == Arrive and last.result == Ok
  observation tooEarly = last.op == Arrive and last.result == NotYet
  observation afterTimeUp = last.op == Arrive and last.result == NoTicket and expired.contains(last.who)
  observation passedOn = last.op == Wait and last.calls != Set()
  // 一人だけが時間切れになり、あとから呼ばれた人は残る
  observation othersStay = last.op == Wait and last.calls != Set() and last.wasCalled.intersect(called) != Set()
  observation calledGivesUp = last.op == Cancel and last.result == Ok and last.wasCalled.contains(last.who)
  observation cannotGiveUp = last.op == Cancel and last.result == TooLate
  observation nextIsCalled = last.op == Leave and last.calls != Set()
  observation notAtTable = last.op == Leave and last.result == NotSeated
}
