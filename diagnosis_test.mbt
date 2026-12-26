///|
fn report_for(
  b : Array[@moon-settle.Batch],
  c : Array[@moon-settle.Credit],
  p : @moon-settle.Policy,
) -> @moon-settle.Report raise {
  guard @moon-settle.reconcile(b, c, p) is Ok([r]) else {
    fail("expected one bucket")
  }
  r
}

///|
test "a date prefix can fail even though every row has an in-window partner" {
  let l = [batch("a", 50L), batch("b", 50L), batch("c", 50L, day=1)]
  let r = [credit("x", 50L), credit("y", 50L, day=2), credit("z", 50L, day=2)]
  let late = report_for(l, r, { ..policy, window: 1, })
  assert_true(late.status == Impossible && late.diagnosis.code == "window")
  assert_true(late.diagnosis.min_window == Some(2))
  assert_true(report_for(l, r, { ..policy, window: 2, }).status == Ambiguous)
  let early = report_for(
    [batch("a", 50L, day=2)],
    [credit("x", 50L, day=1)],
    policy,
  )
  assert_true(
    early.diagnosis.code == "window" && early.diagnosis.min_window is None,
  )
}

///|
test "separate total mismatch, orphan amount, and mutually exclusive candidates" {
  let mismatch = report_for([batch("a", 20L)], [credit("x", 21L)], policy)
  assert_true(mismatch.diagnosis.code == "delta" && mismatch.delta == 1L)
  let impossible = report_for(
    [batch("a", 6L), batch("b", 4L)],
    [credit("x", 3L), credit("y", 7L)],
    policy,
  )
  assert_true(impossible.diagnosis.code == "amount")
  assert_true(impossible.diagnosis.batches == ["a", "b"])
  let conflict = report_for(
    [batch("a", 2L), batch("b", 2L), batch("c", 2L), batch("d", 4L)],
    [credit("x", 2L), credit("y", 4L), credit("z", 4L)],
    { ..policy, max_parts: 1, },
  )
  assert_true(conflict.diagnosis.code == "conflict")
}

///|
test "ambiguity in multiple components includes every row but highlights only the changed groups" {
  let left = [
    batch("a", 10L),
    batch("b", 10L),
    batch("c", 15L),
    batch("d", 15L),
  ]
  let right = [
    credit("x", 10L),
    credit("y", 10L),
    credit("z", 15L),
    credit("w", 15L),
  ]
  let result = report_for(left, right, policy)
  assert_true(result.status == Ambiguous)
  assert_true(result.diagnosis.batches == ["a", "b"])
  assert_true(result.diagnosis.credits == ["x", "y"])
  for plan in result.plans {
    assert_true(@moon-settle.verify_plan(left, right, policy, plan) is Ok(_))
  }
}
