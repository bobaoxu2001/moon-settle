///|
test "never borrow a credit across account or currency" {
  let b = batch("X", 50L)
  let c = credit("Y", 50L)
  guard @moon-settle.reconcile(
      [b, { ..b, account: "B", id: "Z", }],
      [c, { ..c, currency: "EUR", id: "W", }],
      policy,
    )
    is Ok(reports) else {
    fail("valid inputs")
  }
  assert_true(reports.length() == 3)
  assert_true(reports[0].status == Impossible && reports[0].delta == 50L)
  assert_true(reports[1].status == Unique && reports[1].plans.length() == 1)
  assert_true(reports[2].status == Impossible && reports[2].delta == -50L)
}

///|
test "net of refunds and fees can merge into a credit" {
  let b = { ..batch("S1", 105L), refund: 10L, fee: 5L, }
  let c = batch("S2", 10L)
  guard @moon-settle.reconcile([c, b], [credit("x", 100L)], policy) is Ok(rs) else {
    fail("bad input")
  }
  assert_true(rs[0].status == Unique)
  assert_true(rs[0].plans[0][0].batches == ["S1", "S2"])
  assert_true(rs[0].plans[0][0].amount == 100L)
}

///|
test "different complete plans, never assign the same credit twice" {
  let l = [batch("a", 50L), batch("b", 50L), batch("c", 100L)]
  let r = [credit("1", 100L), credit("2", 100L)]
  guard @moon-settle.reconcile(l, r, policy) is Ok(rs) else {
    fail("bad input")
  }
  assert_true(rs[0].status == Ambiguous && rs[0].plans.length() == 2)
  assert_true(
    @moon-settle.reconcile([l[2], l[0], l[1]], [r[1], r[0]], policy) == Ok(rs),
  )
  guard @moon-settle.reconcile(l, r, { ..policy, budget: 1, }) is Ok(short) else {
    fail("bad input")
  }
  assert_true(short[0].status == Limit && short[0].plans.is_empty())
}

///|
test "every smaller budget yields Limit, including cuts inside recursion" {
  // Either credit could absorb the pair of small batches. Even a completed
  // first witness is insufficient to decide this case.
  let left = [batch("A", 3L), batch("B", 7L), batch("C", 10L)]
  let right = [credit("X", 10L), credit("Y", 10L)]
  guard @moon-settle.reconcile(left, right, policy) is Ok([full]) else {
    fail("rejected")
  }
  assert_true(full.status == Ambiguous)
  for budget in 1..<full.steps {
    guard @moon-settle.reconcile(left, right, { ..policy, budget, }) is Ok([r]) else {
      fail("rejected")
    }
    assert_true(r.steps == budget && r.status == Limit && r.plans.is_empty())
  }
  assert_true(
    @moon-settle.reconcile(left, right, { ..policy, budget: full.steps, }) ==
    Ok([full]),
  )
}

///|
test "a dense bucket can time out without starving other accounts" {
  let left = [
    batch("A", 3L),
    batch("B", 7L),
    { ..batch("C", 10L), account: "B", },
  ]
  let right = [credit("X", 10L), { ..credit("Y", 10L), account: "B", }]
  guard @moon-settle.reconcile(left, right, { ..policy, budget: 3, })
    is Ok([a, b]) else {
    fail("rejected")
  }
  assert_true(a.status == Limit && b.status == Unique)
}

///|
test "largest legal file and maximum amount stay exact" {
  let credits = Array::makei(256, i => credit("c\{i}", 9_000_000_000_000_000L))
  guard @moon-settle.reconcile([], credits, policy) is Ok([r]) else {
    fail("rejected")
  }
  assert_true(r.delta == 2_304_000_000_000_000_000L && r.status == Impossible)
}
