# examples/stock.qnt の要件。.ael/stock.k に置く
import ael
import ael.impl
import ael.ref

ael.Requirement("hold_then_buy") {
    title = "確保してから購入"
    statement = "利用者は、残りがあれば商品を 15 分間確保でき、確保している間だけ購入できる。"
}
ael.Invariant("stock_adds_up") {
    title = "在庫の数が合う"
    statement = "残りと、確保中と、購入済みの数を足すと、いつも在庫の数になる。"
    scope = [ref.component("shop")]
}
ael.Invariant("never_oversold") {
    title = "売りすぎない"
    statement = "購入済みの数は、在庫の数を超えない。"
    scope = [ref.component("shop")]
}
ael.Invariant("pay_needs_hold") {
    title = "購入は確保した人だけ"
    statement = "購入が成功するのは、その人が確保しているときだけである。"
    scope = [ref.component("shop")]
}
ael.Component("shop") {
    title = "売り場"
    statement = "在庫の確保、購入、取り消しを受け付ける。"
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
