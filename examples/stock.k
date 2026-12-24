# The requirements of examples/stock.qnt. Goes in .ael/stock.k
import ael
import ael.impl
import ael.ref

ael.Requirement("hold_then_buy") {
    title = "Hold, then buy"
    statement = "A user can hold an item for 15 minutes while any are left, and can buy it only while holding it."
}
ael.Invariant("stock_adds_up") {
    title = "Stock adds up"
    statement = "Items left, held and bought always add up to the number in stock."
    scope = [ref.component("shop")]
}
ael.Invariant("never_oversold") {
    title = "Never oversold"
    statement = "No more items are bought than there were in stock."
    scope = [ref.component("shop")]
}
ael.Invariant("pay_needs_hold") {
    title = "Only holders buy"
    statement = "A purchase succeeds only while that user is holding the item."
    scope = [ref.component("shop")]
}
ael.Component("shop") {
    title = "Shop"
    statement = "The shop lets users hold, buy and cancel items."
    satisfies = [ref.requirement("hold_then_buy")]
    preserves = [ref.invariant("stock_adds_up"), ref.invariant("never_oversold"), ref.invariant("pay_needs_hold")]
}

impl.Bind(ref.requirement("hold_then_buy")) {
    verified_by = [
        impl.file(".quintael/models/stock.qnt", "soldOut")
        impl.file(".quintael/models/stock.qnt", "tooLate")
        impl.file(".ael/stock.k")
    ]
}
impl.Bind(ref.invariant("stock_adds_up")) {
    verified_by = [impl.file(".quintael/models/stock.qnt", "stockAddsUp")]
}
impl.Bind(ref.invariant("never_oversold")) {
    verified_by = [impl.file(".quintael/models/stock.qnt", "neverOversold")]
}
impl.Bind(ref.invariant("pay_needs_hold")) {
    verified_by = [impl.file(".quintael/models/stock.qnt", "payNeedsHold")]
}
