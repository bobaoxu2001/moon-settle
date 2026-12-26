///|
/// 15 possible sorted lot dates, 9 ordered center date pairs, 3 ways
/// to divide four lots among two centers, 3 windows and 2 directions.
/// Each of the 2,430 inputs is checked against all edge subsets.
test "lot boundaries agree with bipartite enumeration in both directions" {
  fn check(lot_days : Array[Int32]) -> Unit raise {
    for a in 0..<=2 {
      for b in 0..<=2 {
        for width in 1..<=3 {
          let amounts = [width.to_int64(), (4 - width).to_int64()]
          let days = [a, b]
          for merge in [true, false] {
            let bs = if merge {
              Array::makei(4, i => batch("b\{i}", 1L, day=lot_days[3 - i]))
            } else {
              Array::makei(2, i => batch("b\{i}", amounts[i], day=days[i]))
            }
            let cs = if merge {
              Array::makei(2, i => credit("c\{i}", amounts[i], day=days[i]))
            } else {
              Array::makei(4, i => credit("c\{i}", 1L, day=lot_days[3 - i]))
            }
            for window in 0..<=2 {
              let p = { ..policy, window, }
              let graphs = oracle_graphs(bs, cs, p)
              let r = report_for(bs, cs, p)
              match graphs.length() {
                0 => assert_true(r.status == Impossible)
                1 => assert_true(r.status == Unique)
                _ => assert_true(r.status == Ambiguous)
              }
              assert_eq(r.plans.length(), graphs.length().min(2))
              let masks = []
              for plan in r.plans {
                assert_true(@moon-settle.verify_plan(bs, cs, p, plan) is Ok(_))
                let mask = witness_graph(plan, bs, cs)
                assert_true(graphs.contains(mask) && !masks.contains(mask))
                masks.push(mask)
              }
            }
          }
        }
      }
    }
  }
  for a in 0..<=2 {
    for b in a..<=2 {
      for c in b..<=2 {
        for d in c..<=2 {
          check([a, b, c, d])
        }
      }
    }
  }
}

///|
test "a dense merge stops only at its budget and never treats internal order as a new plan" {
  let bs = Array::makei(170, i => batch("b\{i}", 10L))
  let cs = Array::makei(85, i => credit("c\{i}", 20L))
  let r = report_for(bs, cs, policy)
  assert_true(r.status == Ambiguous && r.steps == 256)
  assert_true(
    r.diagnosis.batches.length() == 4 && r.diagnosis.credits.length() == 2,
  )
  for plan in r.plans {
    assert_true(@moon-settle.verify_plan(bs, cs, policy, plan) is Ok(_))
  }
  for budget in [1, 3, 4, 255] {
    let cut = report_for(bs, cs, { ..policy, budget, })
    assert_true(
      cut.status == Limit && cut.plans.is_empty() && cut.steps == budget,
    )
  }
  let lots = [batch("a", 2L), batch("b", 2L), batch("c", 2L)]
  let fractional = report_for(lots, [credit("1", 3L), credit("2", 3L)], policy)
  assert_true(
    fractional.status == Impossible && fractional.diagnosis.code == "amount",
  )
  assert_true(report_for(lots, [credit("1", 6L)], policy).status == Unique)
  assert_true(
    report_for(lots, [credit("1", 6L)], { ..policy, max_parts: 2, }).status ==
    Impossible,
  )
}
