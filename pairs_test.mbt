///|
test "a dense payout day needs only one adjacent exchange to disprove uniqueness" {
  let bs = Array::makei(128, i => batch("B\{i}", 500L))
  let cs = Array::makei(128, i => credit("C\{i}", 500L))
  let p = { ..policy, budget: 257, }
  let r = report_for(bs, cs, p)
  assert_true(r.status == Ambiguous && r.steps == 257)
  for plan in r.plans {
    assert_true(@moon-settle.verify_plan(bs, cs, p, plan) is Ok(_))
  }
  assert_true(report_for(bs, cs, { ..p, budget: 256, }).status == Limit)
}

///|
test "ordered pairs agree with all bank permutations over every four-row date multiset" {
  let dates = []
  for a in 0..<=3 {
    for b in a..<=3 {
      for c in b..<=3 {
        for d in c..<=3 {
          dates.push([a, b, c, d])
        }
      }
    }
  }
  for l in dates {
    let bs = Array::makei(4, i => batch("b\{i}", 20L, day=l[3 - i]))
    for r in dates {
      let cs = Array::makei(4, i => credit("c\{i}", 20L, day=r[i]))
      for window in 0..<=3 {
        let mut count = 0
        fn enumerate(i : Int32, mask : Int32) -> Unit {
          if i == 4 {
            count += 1
            return
          }
          for j in 0..<4 {
            let lag = r[j] - l[i]
            if (mask & (1 << j)) == 0 && lag >= 0 && lag <= window {
              enumerate(i + 1, mask | (1 << j))
            }
          }
        }
        enumerate(0, 0)
        let p = { ..policy, window, }
        let answer = report_for(bs, cs, p)
        match count {
          0 => assert_true(answer.status == Impossible)
          1 => assert_true(answer.status == Unique)
          _ => assert_true(answer.status == Ambiguous)
        }
        for plan in answer.plans {
          assert_true(@moon-settle.verify_plan(bs, cs, p, plan) is Ok(_))
        }
      }
    }
  }
}

///|
test "equal totals with incompatible per-amount dates give the conflicting IDs" {
  let left = [batch("a", 10L), batch("b", 12L, day=1)]
  let right = [credit("x", 12L), credit("y", 10L, day=1)]
  // A fourth day would not help the early credit. A value-blind total
  // can also disagree by day here, so make the prefix difference positive.
  let r = report_for(
    [batch("a", 12L), batch("b", 10L, day=1)],
    [credit("x", 10L), credit("y", 12L, day=1)],
    policy,
  )
  assert_true(r.diagnosis.code == "conflict" && r.diagnosis.batches == ["b"])
  assert_true(report_for(left, right, policy).diagnosis.code == "window")
}

///|
test "budget exhaustion before a sorted decision never emits an incomplete plan" {
  let l = [batch("a", 10L), batch("b", 10L)]
  let r = [credit("x", 10L), credit("y", 10L)]
  for budget in 1..<=4 {
    let result = report_for(l, r, { ..policy, budget, })
    assert_true(
      result.status == Limit &&
      result.plans.is_empty() &&
      result.steps == budget,
    )
  }
  assert_true(report_for(l, r, { ..policy, budget: 5, }).status == Ambiguous)
}
