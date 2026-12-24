// A waiting list for a shop. The requirements are in .ael/waitlist.k
module waitlist {
  type Place = Away | Waiting | Called | Seated
  type Op = Open | Join | Arrive | Cancel | Leave | Wait
  type Result = Quiet | Ok | Already | NotYet | NoTicket | TooLate | NotSeated
  // Two tables. Enough people that with both taken, two are still in line to compete for a turn
  pure val PEOPLE = Set("a", "b", "c", "d")
  pure val TABLES = 2

  var queue: List[str]
  var called: Set[str]
  var seated: Set[str]
  // Called 2 and a half minutes ago. Each has their own deadline, so they do not all run out at once
  var halfway: Set[str]
  // People whose last ticket ran out of time
  var expired: Set[str]
  // Number of the last ticket each took; 0 for none yet
  var numbers: str -> int
  var issued: int
  // calls: who was called by this operation. had: their own number before it. wasCalled, wasSeated: how things were before it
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

  // From the line, the called and the seated after an operation, call as many from the front as there are free tables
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
  // 2 and a half minutes pass. For whom it is the second time (5 minutes exactly), time is up, and the next is called
  action wait = all {
    settle(Wait, "", Quiet, queue, called.exclude(halfway), seated, called),
    numbers' = numbers, issued' = issued, expired' = expired.union(halfway),
  }

  action step = {
    nondet who = PEOPLE.oneOf()
    any { join(who), arrive(who), cancel(who), leave(who), wait }
  }

  // What always holds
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

  // Scenes that must come about at least once
  observation alreadyInside = last.op == Join and last.result == Already
  observation lineUpAgain = last.op == Join and last.result == Ok and last.had > 0
  observation calledAtOnce = last.op == Join and last.calls.contains(last.who)
  observation hasToWait = last.op == Join and last.result == Ok and last.calls == Set()
  observation takesSeat = last.op == Arrive and last.result == Ok
  observation tooEarly = last.op == Arrive and last.result == NotYet
  observation afterTimeUp = last.op == Arrive and last.result == NoTicket and expired.contains(last.who)
  observation passedOn = last.op == Wait and last.calls != Set()
  // Only one runs out of time, and those called later stay
  observation othersStay = last.op == Wait and last.calls != Set() and last.wasCalled.intersect(called) != Set()
  observation calledGivesUp = last.op == Cancel and last.result == Ok and last.wasCalled.contains(last.who)
  observation cannotGiveUp = last.op == Cancel and last.result == TooLate
  observation nextIsCalled = last.op == Leave and last.calls != Set()
  observation notAtTable = last.op == Leave and last.result == NotSeated
}
