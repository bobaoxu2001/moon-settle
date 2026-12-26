///|
test "refund and fee are deducted in minor units without floating point" {
  let b : @moon-settle.Batch = {
    id: "s",
    account: "A",
    currency: "USD",
    day: 0,
    gross: 10000L,
    refund: 500L,
    fee: 30L,
  }
  assert_true(b.net() == Ok(9470L))
  assert_true({ ..b, fee: 9500L, }.net() is Err(_))
  assert_true({ ..b, fee: -1L, }.net() is Err(_))
  assert_true({ ..b, gross: 9_223_372_036_854_775_807L, }.net() is Err(_))
  assert_true(
    { ..b, gross: 9_000_000_000_000_000L, }.net() == Ok(8_999_999_999_999_470L),
  )
}
