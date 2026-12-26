///|
/// For each allowed edge mask, require no edge or any single allowed
/// edge. Independently filter all feasible bipartite graphs before
/// comparing the decision, both plans, and each whole-group label.
fn compare_graph_masks(
  bs : Array[@moon-settle.Batch],
  cs : Array[@moon-settle.Credit],
) -> Int32 raise {
  let n = bs.length()
  let m = cs.length()
  let graphs = oracle_graphs(bs, cs, policy)
  let mut cases = 0
  for allowed in 0..<(1 << (n * m)) {
    let blocked = []
    for i, b in bs {
      for j, c in cs {
        if (allowed & (1 << (i * m + j))) == 0 {
          blocked.push(fact(b.id, c.id, false))
        }
      }
    }
    for k in 0..<=(n * m) {
      let required = if k == 0 { 0 } else { 1 << (k - 1) }
      if (allowed & required) != required {
        continue
      }
      let links = blocked.copy()
      if k > 0 {
        links.push(fact(bs[(k - 1) / m].id, cs[(k - 1) % m].id, true))
      }
      let valid = graphs.filter(g => {
        (g & allowed) == g && (g & required) == required
      })
      guard @moon-settle.reconcile(bs, cs, policy, links~) is Ok([r]) else {
        fail("invalid generated case")
      }
      match valid.length() {
        0 => assert_true(r.status == Impossible)
        1 => assert_true(r.status == Unique)
        _ => assert_true(r.status == Ambiguous)
      }
      assert_eq(r.plans.length(), valid.length().min(2))
      let observed = []
      for plan in r.plans {
        let mask = witness_graph(plan, bs, cs)
        assert_true(valid.contains(mask) && !observed.contains(mask))
        observed.push(mask)
        assert_true(
          @moon-settle.verify_plan(bs, cs, policy, plan, links~) is Ok(_),
        )
      }
      if valid.is_empty() {
        assert_true(r.stability.is_empty())
      } else {
        assert_eq(r.stability.length(), r.plans[0].length())
        for h, group in r.plans[0] {
          let mut subset = 0
          for i, b in bs {
            for j, c in cs {
              if group.batches.contains(b.id) && group.credits.contains(c.id) {
                subset = subset | (1 << (i * m + j))
              }
            }
          }
          let fixed = valid.all(g => (g & subset) == subset)
          assert_eq(r.stability[h], if fixed { "forced" } else { "variable" })
        }
      }
      cases += 1
    }
  }
  cases
}

///|
test "all 7,936 small forbidden graphs and their optional single positive evidence edge" {
  let b = Array::makei(4, i => batch("b\{i}", 1L))
  let c = Array::makei(4, i => credit("c\{i}", 1L))
  let mut count = compare_graph_masks(b[:3].to_owned(), c[:3].to_owned())
  for width in [1L, 2L] {
    count += compare_graph_masks(b, [
      credit("x", width),
      credit("y", 4L - width),
    ])
    count += compare_graph_masks([batch("x", width), batch("y", 4L - width)], c)
  }
  assert_eq(count, 7936)
}

///|
test "a pinned edge in a dense merge leaves the rest of its group variable" {
  let bs = Array::makei(170, i => batch("b\{i}", 50L))
  let cs = Array::makei(85, i => credit("c\{i}", 100L))
  let links = [fact("b0", "c0", true)]
  guard @moon-settle.reconcile(bs, cs, policy, links~) is Ok([r]) else {
    fail("invalid merge")
  }
  assert_true(r.status == Ambiguous && r.stability.length() == 85)
  assert_true(r.steps < 25000 && r.stability.all(s => s == "variable"))
  for plan in r.plans {
    assert_true(@moon-settle.verify_plan(bs, cs, policy, plan, links~) is Ok(_))
  }
  for budget in [1, 14450, r.steps - 1] {
    guard @moon-settle.reconcile(bs, cs, { ..policy, budget, }, links~)
      is Ok([tight]) else {
      fail("invalid budget")
    }
    assert_true(tight.status == Limit && tight.steps == budget)
    assert_true(tight.plans.is_empty() && tight.stability.is_empty())
  }
}

///|
test "divisibility and mixed-direction fallback under constraints" {
  let bs = [batch("a", 2L), batch("b", 2L), batch("c", 2L)]
  let links = [fact("a", "x", true)]
  assert_true(
    @moon-settle.reconcile(
      bs,
      [credit("x", 3L), credit("y", 3L)],
      policy,
      links~,
    )
    is Ok([{ status: Impossible, .. }]),
  )
  let bank = [credit("x", 1L), credit("y", 1L), credit("z", 4L)]
  assert_true(
    @moon-settle.reconcile(bs, bank, policy, links~)
    is Ok([{ status: Unique, .. }]),
  )
  assert_true(
    @moon-settle.reconcile(
      bs,
      [credit("x", 1L), credit("y", 5L)],
      policy,
      links~,
    )
    is Ok([{ status: Impossible, .. }]),
  )
  assert_true(@moon-settle.read_request("[]").contains("\"error\""))
}
