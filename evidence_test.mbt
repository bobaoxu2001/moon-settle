///|
fn fact(batch : String, credit : String, required : Bool) -> @moon-settle.Link {
  { batch, credit, required, }
}

///|
test "a third assignment changes a group that looks stable in both witnesses" {
  let bs = [batch("a", 5L), batch("b", 5L), batch("c", 5L), batch("d", 8L)]
  let cs = [credit("w", 5L), credit("x", 5L), credit("y", 5L), credit("z", 8L)]
  let r = report_for(bs, cs, policy)
  assert_true(r.plans[0][2] == r.plans[1][2])
  assert_eq(r.stability, ["variable", "variable", "variable", "forced"])
  let links = [fact("a", "w", true), fact("b", "y", false)]
  guard @moon-settle.reconcile(bs, cs, policy, links~) is Ok([resolved]) else {
    fail("bad facts")
  }
  assert_true(resolved.status == Unique)
  assert_true(resolved.stability.all(s => s == "forced"))
  assert_true(
    @moon-settle.verify_plan(bs, cs, policy, resolved.plans[0], links~) is Ok(_),
  )
  assert_true(
    @moon-settle.verify_plan(bs, cs, policy, r.plans[1], links~) is Err(_),
  )
  assert_true(
    @moon-settle.reconcile(bs, cs, policy, links=[links[1], links[0]]) ==
    Ok([resolved]),
  )
}

///|
test "requiring one edge of a split does not lock all its other members" {
  let bs = [batch("a", 10L), batch("b", 6L)]
  let cs = [credit("x", 4L), credit("y", 6L), credit("z", 6L)]
  let first = fact("a", "x", true)
  guard @moon-settle.reconcile(bs, cs, policy, links=[first]) is Ok([r]) else {
    fail("invalid split")
  }
  assert_true(r.status == Ambiguous && r.stability == ["variable", "variable"])
  for plan in r.plans {
    assert_true(
      @moon-settle.verify_plan(bs, cs, policy, plan, links=[first]) is Ok(_),
    )
  }
  let facts = [first, fact("a", "z", false)]
  guard @moon-settle.reconcile(bs, cs, policy, links=facts) is Ok([u]) else {
    fail("bad data")
  }
  assert_true(
    u.status == Unique && u.plans[0].any(g => g.credits == ["x", "y"]),
  )
  guard @moon-settle.reconcile(bs, cs, policy, links=[fact("b", "x", true)])
    is Ok([bad]) else {
    fail("bad data")
  }
  assert_true(bad.status == Impossible && bad.diagnosis.code == "evidence")
  assert_true(bad.plans.is_empty() && bad.stability.is_empty())
}

///|
test "inconsistent or stale references cannot silently change the ledger" {
  let bs = [batch("s", 10L)]
  let cs = [credit("c", 10L)]
  let same = fact("s", "c", true)
  for
    bad in [
      [same, same],
      [same, fact("s", "c", false)],
      [fact("unknown", "c", true)],
      [fact("s", "unknown", false)],
      Array::make(257, same),
    ] {
    assert_true(@moon-settle.reconcile(bs, cs, policy, links=bad) is Err(_))
    assert_true(
      @moon-settle.verify_plan(bs, cs, policy, [], links=bad) is Err(_),
    )
  }
  let other = { ..cs[0], account: "other", }
  assert_true(
    @moon-settle.reconcile(bs, [other], policy, links=[same]) is Err(_),
  )
  let other = { ..cs[0], currency: "EUR", }
  assert_true(
    @moon-settle.reconcile(bs, [other], policy, links=[same]) is Err(_),
  )
}

///|
test "strict wire rules survive evidence replay even if a saved report is forged" {
  let raw =
    #|{"window":1,"max_parts":1,"budget":1000,
    #|"batches":[{"id":"s","account":"A","currency":"USD","day":1,"gross":"2","refund":"0","fee":"0"}],
    #|"credits":[{"id":"c","account":"A","currency":"USD","day":1,"amount":"2"}],
    #|"links":[{"batch":"s","credit":"c","required":false}]}
  let saved = "{\"input\":\{raw},\"output\":{\"status\":\"unique\"}}"
  let restored = @moon-settle.read_request(saved)
  assert_true(restored.contains("\"required\":false"))
  assert_true(
    @moon-settle.reconcile_json(restored).contains("\"status\":\"impossible\""),
  )
  for
    bad in [
      raw.replace(old="false", new="0"),
      raw.replace(old="false", new="null"),
      raw.replace(old="false", new="true,\"extra\":false"),
      raw.replace(old="\"batch\":\"s\"", new="\"batch\":\"x\""),
      raw.replace(old="\"links\":[", new="\"links\":null,\"another\":["),
      raw.replace(old="\"required\"", new="\"other\""),
    ] {
    assert_true(@moon-settle.read_request(bad).contains("\"error\""))
    assert_true(@moon-settle.reconcile_json(bad).contains("\"error\""))
  }
}

///|
/// The first child of a forbidden-group re-search dead-ends. Another
/// child still yields a valid cover. The two displayed plans both share
/// B2-C4, yet two of the four feasible covers omit this group.
test "stability challenges must continue after the first dead branch" {
  let amounts = [9L, 1L, 1L, 3L, 2L]
  let day = [1, 2, 0, 3, 3]
  let bs = Array::makei(5, i => batch("B\{i}", amounts[i], day=day[i]))
  let values = [3L, 4L, 2L, 1L, 1L, 5L]
  let dates = [3, 3, 4, 4, 3, 4]
  let cs = Array::makei(6, i => credit("C\{i}", values[i], day=dates[i]))
  let links = [fact("B0", "C0", false)]
  guard @moon-settle.reconcile(bs, cs, policy, links~) is Ok([r]) else {
    fail("bad input")
  }
  assert_true(r.status == Ambiguous && r.audit_steps > 0)
  for i, g in r.plans[0] {
    if g.batches == ["B0"] {
      assert_true(g.credits == ["C1", "C5"] && r.stability[i] == "forced")
    } else {
      assert_eq(r.stability[i], "variable")
    }
  }
  for budget in r.steps..<(r.steps + r.audit_steps) {
    guard @moon-settle.reconcile(bs, cs, { ..policy, budget, }, links~)
      is Ok([cut]) else {
      fail("bad input")
    }
    assert_true(cut.status == Ambiguous && cut.plans == r.plans)
    assert_eq(cut.steps + cut.audit_steps, budget)
    assert_true(cut.stability.contains("unknown"))
    for i, state in cut.stability {
      assert_true(state == "unknown" || state == r.stability[i])
    }
  }
}
