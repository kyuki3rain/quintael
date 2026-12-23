import ael
import ael.impl
import ael.ref

ael.Component("reception") {
    title = "受付"
    statement = "整理券を配り、席が空くたびに次の人を呼び、来た人を席に案内する。"
    satisfies = [
        ref.requirement("take_a_ticket")
        ref.requirement("called_in_turn")
        ref.requirement("take_the_seat")
        ref.requirement("no_show_passes_on")
        ref.requirement("give_up")
        ref.requirement("free_the_table")
    ]
    preserves = [
        ref.invariant("never_overfull")
        ref.invariant("no_idle_table")
        ref.invariant("in_order")
        ref.invariant("one_place_each")
        ref.invariant("seat_needs_call")
    ]
}
impl.Bind(ref.component("reception")) { owns = [impl.glob("**")] }
