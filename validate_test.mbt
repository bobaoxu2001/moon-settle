///|
let policy : @moon-settle.Policy = { window: 3, max_parts: 3, budget: 50000, }

///|
fn batch(id : String, gross : Int64, day~ : Int32 = 0) -> @moon-settle.Batch {
  { id, gross, account: "A", currency: "USD", day, refund: 0L, fee: 0L, }
}

///|
fn credit(id : String, amount : Int64, day~ : Int32 = 0) -> @moon-settle.Credit {
  { id, amount, account: "A", currency: "USD", day, }
}

///|
test "separate ID namespaces but duplicate on either side is an error" {
  let b = batch("X", 50L)
  let c = credit("X", 50L)
  assert_true(@moon-settle.validate([b], [c], policy) is Ok(_))
  assert_true(
    @moon-settle.validate([b, { ..b, account: "Y", }], [c], policy) is Err(_),
  )
  assert_true(@moon-settle.validate([b], [c, c], policy) is Err(_))
}

///|
test "validate dimensions and values before search" {
  let b = batch("X", 50L)
  for
    bad in [
      { ..b, account: " ", },
      { ..b, id: "x\ny", },
      { ..b, day: 1000001, },
      { ..b, currency: "usd", },
      { ..b, refund: 51L, },
    ] {
    assert_true(@moon-settle.validate([bad], [], policy) is Err(_))
  }
  for
    p in [
      { ..policy, budget: 0, },
      { ..policy, window: 366, },
      { ..policy, max_parts: 7, },
    ] {
    assert_true(@moon-settle.validate([b], [], p) is Err(_))
  }
  assert_true(@moon-settle.validate([], [], policy) is Err(_))
  assert_true(@moon-settle.validate(Array::make(257, b), [], policy) is Err(_))
  assert_true(@moon-settle.validate([], [credit("X", 0L)], policy) is Err(_))
}

///|
test "visually empty and directional identifiers cannot masquerade as evidence" {
  let b = batch("交易 甲", 70L)
  for
    key in [
      "\u3000", "\u00a0A", "A\u00a0", "B\u200b", "B\u202e", "B\ufeff", "A\u0085B",
    ] {
    assert_true(
      @moon-settle.validate([{ ..b, account: key, }], [], policy) is Err(_),
    )
    assert_true(
      @moon-settle.validate([{ ..b, id: key, }], [], policy) is Err(_),
    )
  }
  assert_true(@moon-settle.validate([b], [], policy) is Ok(_))
}
