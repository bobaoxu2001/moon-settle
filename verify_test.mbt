///|
fn claim(
  batches : Array[String],
  credits : Array[String],
  amount : Int64,
) -> @moon-settle.Group {
  { batches, credits, amount, }
}

///|
test "verify an unordered whole file or just one report's rows" {
  let a = { ..batch("A", 105L, day=3), refund: 10L, fee: 5L, }
  let b = { ..batch("B", 80L), account: "other", currency: "CNY", }
  let c = { ..b, id: "C", gross: 20L, day: 2, }
  let x = credit("A", 60L, day=6)
  let y = credit("Y", 30L, day=3)
  let z = { ..credit("Z", 100L, day=2), account: "other", currency: "CNY", }
  let split = claim(["A"], ["Y", "A"], 90L)
  let merge = claim(["C", "B"], ["Z"], 100L)
  // A one-step search could not enumerate this assignment.
  let tiny = { ..policy, budget: 1, }
  assert_true(
    @moon-settle.verify_plan([a, c, b], [x, z, y], tiny, [merge, split])
    is Ok(_),
  )
  assert_true(@moon-settle.verify_plan([a], [x, y], tiny, [split]) is Ok(_))
  assert_true(
    @moon-settle.verify_plan([a, c, b], [x, z, y], tiny, [split]) ==
    Err("unassigned rows: batches=2, credits=1"),
  )
  assert_true(@moon-settle.verify_plan([a], [x, y], tiny, []) is Err(_))
}

///|
test "verify rejects fictitious rows and duplicate claims even at identical values" {
  let left = [batch("A", 50L), batch("B", 50L)]
  let right = [credit("X", 50L), credit("Y", 50L)]
  let first = claim(["A"], ["X"], 50L)
  for
    bad in [
      claim(["A"], ["Y"], 50L),
      claim(["B"], ["X"], 50L),
      claim(["Z"], ["Y"], 50L),
      claim(["B"], ["Z"], 50L),
      claim(["B"], ["Y"], 49L),
    ] {
    assert_true(
      @moon-settle.verify_plan(left, right, policy, [first, bad]) is Err(_),
    )
  }
  // Repeated IDs inside a single group can also appear to balance.
  assert_true(
    @moon-settle.verify_plan(left, [credit("X", 100L)], policy, [
      claim(["A", "A"], ["X"], 100L),
    ])
    is Err(_),
  )
  assert_true(
    @moon-settle.verify_plan([batch("A", 100L)], right, policy, [
      claim(["A"], ["Y", "Y"], 100L),
    ])
    is Err(_),
  )
  guard @moon-settle.reconcile(left, right, policy)
    is Ok([{ status: Ambiguous, plans: [p, q], .. }]) else {
    fail("expected two witnesses")
  }
  for plan in [p, q] {
    assert_true(@moon-settle.verify_plan(left, right, policy, plan) is Ok(_))
  }
}

///|
test "verify checks every edge including later members and both time bounds" {
  let a = batch("A", 40L, day=3)
  let b = batch("B", 60L, day=1)
  let x = credit("X", 100L, day=4)
  let merge = [claim(["A", "B"], ["X"], 100L)]
  assert_true(@moon-settle.verify_plan([a, b], [x], policy, merge) is Ok(_))
  for
    bad in [
      { ..b, account: "other", },
      { ..b, currency: "CAD", },
      { ..b, day: 0, },
      { ..b, day: 5, },
      { ..b, fee: 1L, },
    ] {
    assert_true(
      @moon-settle.verify_plan([a, bad], [x], policy, merge) is Err(_),
    )
  }
  let left = [batch("S", 100L, day=1)]
  let split = [claim(["S"], ["Y", "Z"], 100L)]
  let y = credit("Y", 70L, day=3)
  let z = credit("Z", 30L, day=4)
  assert_true(@moon-settle.verify_plan(left, [y, z], policy, split) is Ok(_))
  for
    bad in [
      { ..z, account: "other", },
      { ..z, currency: "CAD", },
      { ..z, day: 0, },
      { ..z, day: 5, },
      { ..z, amount: 29L, },
    ] {
    assert_true(
      @moon-settle.verify_plan(left, [y, bad], policy, split) is Err(_),
    )
  }
}

///|
test "verify enforces group shape and policy even with balanced totals" {
  let left = [batch("A", 5L), batch("B", 5L)]
  let right = [credit("X", 5L), credit("Y", 5L)]
  for
    bad in [
      claim([], ["Y"], 5L),
      claim(["A"], [], 5L),
      claim(["A", "B"], ["X", "Y"], 10L),
    ] {
    assert_true(@moon-settle.verify_plan(left, right, policy, [bad]) is Err(_))
  }
  let strict = { ..policy, max_parts: 1, }
  assert_true(
    @moon-settle.verify_plan(left, [credit("X", 10L)], strict, [
      claim(["A", "B"], ["X"], 10L),
    ])
    is Err(_),
  )
  assert_true(
    @moon-settle.verify_plan([batch("A", 10L)], right, strict, [
      claim(["A"], ["X", "Y"], 10L),
    ])
    is Err(_),
  )
  // Invalid inputs fail validation before any ID can overwrite another.
  assert_true(
    @moon-settle.verify_plan([left[0], left[0]], [right[0]], policy, [
      claim(["A"], ["X"], 5L),
    ])
    is Err(_),
  )
}
