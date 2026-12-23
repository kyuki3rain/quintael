# お店の順番待ちの要件。モデルは .quintael/models/waitlist.qnt
import ael
import ael.impl
import ael.ref

ael.Requirement("take_a_ticket") {
    title = "整理券を取る"
    statement = "客は名前を言って、1 から順に増える番号の整理券を取れる。"
    description = "待っている間、呼ばれている間、席にいる間にもう一度取ろうとすると、新しい番号は出ず、今の状態のまま断られる。取り消し、時間切れ、退店のあとは、新しい番号で並び直せる。番号は、店を開けている間は 1 に戻らない。"
}
ael.Requirement("called_in_turn") {
    title = "空いたら呼ばれる"
    statement = "席が空いていれば、待っている人が番号の小さい順に、空いている席の数だけすぐに呼ばれる。"
    description = "席が空いているときに整理券を取った人は、その場で呼ばれる。呼ばれた人の分の席は、来るまで空けておく。"
}
ael.Requirement("take_the_seat") {
    title = "呼ばれたら席に着く"
    statement = "呼ばれた客は、呼ばれてから 5 分たつ前に受付に来れば席に着ける。"
    description = "まだ呼ばれていない人、有効な整理券の無い人、もう席にいる人は、それぞれの理由で断られる。ちょうど 5 分は時間切れとする。"
}
ael.Requirement("no_show_passes_on") {
    title = "来なければ次の人へ"
    statement = "呼ばれてから 5 分たっても来ない客の整理券は無効になり、席は次の人に回る。"
    description = "5 分は人ごとに数え、ほかの人の時間切れには左右されない。次の人は、前の人が時間切れになった時刻に呼ばれたものとして、そこから 5 分を数える。"
}
ael.Requirement("give_up") {
    title = "並ぶのをやめる"
    statement = "客は、席に着く前なら、呼ばれたあとでも整理券を取り消せる。"
    description = "席に着いたあとや、有効な整理券が無いときは断られる。"
}
ael.Requirement("free_the_table") {
    title = "席を空ける"
    statement = "席にいる客が帰ると、その席が空く。"
    description = "席にいない人を帰そうとすると断られる。"
}

ael.Invariant("never_overfull") {
    title = "席より多く入れない"
    statement = "呼ばれている人と席にいる人の合計は、席の数を超えない。"
    scope = [ref.component("reception")]
}
ael.Invariant("no_idle_table") {
    title = "空席のまま待たせない"
    statement = "待っている人がいる間は、どの席も、呼ばれた人か席にいる人で埋まっている。"
    scope = [ref.component("reception")]
}
ael.Invariant("in_order") {
    title = "順番を抜かされない"
    statement = "呼ばれている人と席にいる人の番号は、待っている誰の番号よりも小さい。"
    scope = [ref.component("reception")]
}
ael.Invariant("one_place_each") {
    title = "一人は一か所だけ"
    statement = "同じ人が、待つ列、呼び出し中、席のうち二か所以上に同時にいることも、列に二度並ぶこともない。"
    scope = [ref.component("reception")]
}
ael.Invariant("seat_needs_call") {
    title = "席に着くのは呼ばれた人だけ"
    statement = "席に着けるのは、その直前に呼ばれている状態だった人だけである。"
    scope = [ref.component("reception")]
}

ael.Decision("no_show_loses_ticket") {
    title = "時間切れは並び直し"
    statement = "時間切れになった整理券は列に戻さず、無効にする。"
    rationale = "帰ってしまった人が何度も呼ばれると、そのたびに席が 5 分空き、待っている人の順番が進まない。"
    motivated_by = [ref.requirement("no_show_passes_on")]
    governs = [ref.component("reception")]
    rejected_alternatives = { back_of_the_queue = "もういない人が列に残り続け、席が 5 分ずつ無駄に空く。" }
}
ael.Decision("name_is_the_person") {
    title = "名前で人を見分ける"
    statement = "同じ名前は同じ人とみなし、本人かどうかは確かめない。"
    rationale = "Quintael の使い方を見せる見本なので、ログインを足すと見せたいことが埋もれる。"
    motivated_by = [ref.requirement("take_a_ticket")]
    governs = [ref.component("reception")]
    rejected_alternatives = { login = "見本の大半がログインの話になる。実際の店で使うなら要る。" }
}

impl.Bind(ref.requirement("take_a_ticket")) {
    verified_by = [
        impl.file(".quintael/models/waitlist.qnt", "alreadyInside")
        impl.file(".quintael/models/waitlist.qnt", "lineUpAgain")
        impl.file(".ael/waitlist.k")
    ]
}
impl.Bind(ref.requirement("called_in_turn")) {
    verified_by = [
        impl.file(".quintael/models/waitlist.qnt", "calledAtOnce")
        impl.file(".quintael/models/waitlist.qnt", "hasToWait")
    ]
}
impl.Bind(ref.requirement("take_the_seat")) {
    verified_by = [
        impl.file(".quintael/models/waitlist.qnt", "tooEarly")
        impl.file(".quintael/models/waitlist.qnt", "afterTimeUp")
        impl.file(".quintael/models/waitlist.qnt", "takesSeat")
    ]
}
impl.Bind(ref.requirement("no_show_passes_on")) {
    verified_by = [
        impl.file(".quintael/models/waitlist.qnt", "passedOn")
        impl.file(".quintael/models/waitlist.qnt", "othersStay")
    ]
}
impl.Bind(ref.requirement("give_up")) {
    verified_by = [
        impl.file(".quintael/models/waitlist.qnt", "calledGivesUp")
        impl.file(".quintael/models/waitlist.qnt", "cannotGiveUp")
    ]
}
impl.Bind(ref.requirement("free_the_table")) {
    verified_by = [
        impl.file(".quintael/models/waitlist.qnt", "nextIsCalled")
        impl.file(".quintael/models/waitlist.qnt", "notAtTable")
    ]
}
impl.Bind(ref.invariant("never_overfull")) {
    verified_by = [impl.file(".quintael/models/waitlist.qnt", "neverOverfull")]
}
impl.Bind(ref.invariant("no_idle_table")) {
    verified_by = [impl.file(".quintael/models/waitlist.qnt", "noIdleTable")]
}
impl.Bind(ref.invariant("in_order")) {
    verified_by = [impl.file(".quintael/models/waitlist.qnt", "inOrder")]
}
impl.Bind(ref.invariant("one_place_each")) {
    verified_by = [impl.file(".quintael/models/waitlist.qnt", "onePlaceEach")]
}
impl.Bind(ref.invariant("seat_needs_call")) {
    verified_by = [impl.file(".quintael/models/waitlist.qnt", "seatNeedsCall")]
}
