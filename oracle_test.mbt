///|
/// Represent a settlement as a bipartite graph (at most nine possible edges).
/// In a star every edge carries the entire value of its leaf, hence the smaller
/// of its endpoints. Conversely, if every positive vertex spends its balance
/// this way, a vertex with two or more neighbours can only touch leaves:
/// each neighbour is strictly smaller and spends its whole balance here.
fn oracle_graphs(
  batches : Array[@moon-settle.Batch],
  credits : Array[@moon-settle.Credit],
  policy : @moon-settle.Policy,
) -> Array[Int32] {
  let n = batches.length()
  let m = credits.length()
  let nets = batches.map(b => b.gross - b.refund - b.fee)
  let graphs = []
  for mask in 1..<(1 << (n * m)) {
    let left = nets.copy()
    let right = credits.map(c => c.amount)
    let degree = Array::make(n + m, 0)
    let mut valid = true
    for i, b in batches {
      for j, c in credits {
        if (mask & (1 << (i * m + j))) == 0 {
          continue
        }
        let lag = c.day - b.day
        if lag < 0 || lag > policy.window {
          valid = false
          break
        }
        let flow = if nets[i] < c.amount { nets[i] } else { c.amount }
        left[i] -= flow
        right[j] -= flow
        degree[i] += 1
        degree[n + j] += 1
      }
      if !valid || left[i] != 0 {
        valid = false
        break
      }
    }
    if valid && right.all(x => x == 0) && degree.all(d => d <= policy.max_parts) {
      graphs.push(mask)
    }
  }
  graphs
}

///|
/// Convert each returned plan to the same representation, checking coverage
/// and group amounts separately so a repeated or omitted ID cannot disappear.
fn witness_graph(
  plan : Array[@moon-settle.Group],
  batches : Array[@moon-settle.Batch],
  credits : Array[@moon-settle.Credit],
) -> Int32 raise {
  let n = batches.length()
  let m = credits.length()
  let seen = Array::make(n + m, 0)
  let mut mask = 0
  for group in plan {
    assert_true(group.batches.length() == 1 || group.credits.length() == 1)
    let mut net = 0L
    let mut amount = 0L
    for id in group.batches {
      guard batches.search_by(b => b.id == id) is Some(i) else {
        fail("Unknown batch \{id}")
      }
      let b = batches[i]
      net += b.gross - b.refund - b.fee
      seen[i] += 1
    }
    for id in group.credits {
      guard credits.search_by(c => c.id == id) is Some(j) else {
        fail("Unknown credit \{id}")
      }
      amount += credits[j].amount
      seen[n + j] += 1
      for i, b in batches {
        if group.batches.contains(b.id) {
          mask = mask | (1 << (i * m + j))
        }
      }
    }
    assert_eq(group.amount, net)
    assert_eq(group.amount, amount)
  }
  assert_true(seen.all(count => count == 1))
  mask
}

///|
/// All ordered ways to split a positive total into one to three positive parts.
fn oracle_amounts(total : Int32) -> Array[Array[Int32]] {
  let vectors = [[total]]
  for a in 1..<total {
    vectors.push([a, total - a])
    for b in 1..<(total - a) {
      vectors.push([a, b, total - a - b])
    }
  }
  vectors
}

///|
fn oracle_case(
  left : Array[Int32],
  right : Array[Int32],
  parts : Int32,
  window : Int32,
  staggered : Bool,
) -> Unit raise {
  let batches : Array[@moon-settle.Batch] = []
  let credits : Array[@moon-settle.Credit] = []
  for i, x in left {
    batches.push({
      id: "b\{i}",
      account: "A",
      currency: "USD",
      day: if staggered {
        10 + i
      } else {
        10
      },
      gross: x.to_int64() + 3,
      refund: 1,
      fee: 2,
    })
  }
  for j, y in right {
    credits.push({
      id: "c\{j}",
      account: "A",
      currency: "USD",
      day: if staggered {
        12 - j
      } else {
        10
      },
      amount: y.to_int64(),
    })
  }
  let policy : @moon-settle.Policy = {
    window,
    max_parts: parts,
    budget: 100000,
  }
  let solutions = oracle_graphs(batches, credits, policy)
  let l = left.map(x => x.to_string()).join(",")
  let r = right.map(x => x.to_string()).join(",")
  let context = "left=\{l} right=\{r} parts=\{parts} window=\{window} staggered=\{staggered}"
  guard @moon-settle.reconcile(batches, credits, policy) is Ok([report]) else {
    fail("Expected exactly one report: \{context}")
  }
  let count = match report.status {
    @moon-settle.Impossible => 0
    @moon-settle.Unique => 1
    @moon-settle.Ambiguous => 2
    @moon-settle.Limit => fail("Unexpected search limit: \{context}")
  }
  let expected = if solutions.length() >= 2 { 2 } else { solutions.length() }
  assert_true(
    count == expected,
    msg="Expected \{expected} witnesses, got \{count}: \{context}",
  )
  assert_eq(report.plans.length(), expected)
  let observed = []
  for plan in report.plans {
    assert_true(
      @moon-settle.verify_plan(batches, credits, policy, plan) is Ok(_),
    )
    let graph = witness_graph(plan, batches, credits)
    assert_true(solutions.contains(graph), msg="Invalid plan: \{context}")
    assert_false(observed.contains(graph), msg="Duplicate plan: \{context}")
    observed.push(graph)
  }
}

///|
/// For totals 1 through 5, the number of ordered splits on either side is
/// 1, 2, 4, 7, 11. Six policies on all 191 pairs give 1,146 small ledgers.
test "reconciliation agrees with exhaustive graph enumeration on small ledgers" {
  for total in 1..<=5 {
    let vectors = oracle_amounts(total)
    for left in vectors {
      for right in vectors {
        for parts in 1..<=3 {
          oracle_case(left, right, parts, 0, false)
        }
        for window in 0..<=2 {
          oracle_case(left, right, 3, window, true)
        }
      }
    }
  }
}
