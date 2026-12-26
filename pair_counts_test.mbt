///|
test "every three-by-three exclusion pattern agrees with a direct permutation oracle" {
  let bs = Array::makei(3, i => batch("b\{i}", 1L))
  let cs = Array::makei(3, i => credit("c\{i}", 1L))
  let p = { ..policy, max_parts: 1, budget: 1, }
  for mask in 0..<512 {
    let links : Array[@moon-settle.Link] = []
    for i in 0..<3 {
      for j in 0..<3 {
        if (mask & (1 << (3 * i + j))) != 0 {
          links.push({ batch: bs[i].id, credit: cs[j].id, required: false, })
        }
      }
    }
    let counts = Array::makei(3, _ => Array::make(3, 0L))
    let mut total = 0L
    for js in [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]] {
      let plan : Array[@moon-settle.Group] = Array::makei(3, i => {
        batches: [bs[i].id],
        credits: [cs[js[i]].id],
        amount: 1L,
      })
      if @moon-settle.verify_plan(bs, cs, p, plan, links~) is Ok(_) {
        total += 1L
        for i, j in js {
          counts[i][j] += 1L
        }
      }
    }
    guard @moon-settle.pair_counts(bs, cs, p, links~) is Ok(got) else {
      fail("valid graph")
    }
    assert_true(
      got.total == total && got.by_pair == counts,
      msg="exclusion mask \{mask}",
    )
  }
}

///|
test "account, lag, net, source order, and required receipts constrain counts" {
  let p = { ..policy, max_parts: 1, window: 1, }
  let bs = [
    { ..batch("b0", 8L), refund: 2L, fee: 1L, },
    batch("b1", 5L, day=1),
    { ..batch("b2", 5L), account: "B", },
  ]
  let cs = [
    credit("c0", 5L, day=1),
    { ..credit("c1", 5L), account: "B", },
    credit("c2", 5L, day=1),
  ]
  let fact : @moon-settle.Link = { batch: "b1", credit: "c0", required: true, }
  guard @moon-settle.pair_counts(bs, cs, p) is Ok(all) else {
    fail("valid ledger")
  }
  assert_true(
    all.total == 2L && all.by_pair == [[1L, 0L, 1L], [1L, 0L, 1L], [0L, 2L, 0L]],
  )
  guard @moon-settle.pair_counts(bs, cs, p, links=[fact]) is Ok(one) else {
    fail("valid receipt")
  }
  assert_true(one.total == 1L && one.by_pair[0] == [0L, 0L, 1L])
  guard @moon-settle.pair_counts(bs, cs, p, links=[
      fact,
      { ..fact, credit: "c2", },
    ])
    is Ok(none) else {
    fail("conflicting receipts")
  }
  assert_true(none.total == 0L)
  assert_true(@moon-settle.pair_counts(bs, cs, p, links=[fact, fact]) is Err(_))
  assert_true(@moon-settle.pair_counts(bs, cs, policy) is Err(_))
  guard @moon-settle.pair_counts(bs, [cs[0], cs[1], credit("c2", 5L, day=3)], p)
    is Ok(late) else {
    fail("lag")
  }
  assert_true(late.total == 0L)
  guard @moon-settle.pair_counts(bs, [], p) is Ok(empty) else {
    fail("empty side")
  }
  assert_true(empty.total == 0L && empty.by_pair == [[], [], []])
}

///|
test "bounded exact counts through the largest supported complete graph" {
  let p = { ..policy, max_parts: 1, }
  let bs = Array::makei(16, i => batch("b\{i}", 1L))
  let cs = Array::makei(16, i => credit("c\{i}", 1L))
  guard @moon-settle.pair_counts(bs, cs, p) is Ok(ans) else { fail("cap") }
  assert_eq(ans.total, 20922789888000L)
  assert_true(ans.by_pair.all(row => row.all(x => x == 1307674368000L)))
  bs.push(batch("more", 1L))
  assert_true(@moon-settle.pair_counts(bs, cs, p) is Err(_))
}

///|
test "counter uses the strict decoder and returns exact decimal strings" {
  let raw =
    #|{"batches":[{"id":"S","account":"A","currency":"USD","day":1,"gross":"5","refund":"0","fee":"0"}],
    #|"credits":[{"id":"T","account":"A","currency":"USD","day":1,"amount":"5"}],"window":1,"max_parts":1,"budget":1}
  let out = @moon-settle.pair_counts_json(raw)
  assert_true(
    out.contains("\"total\":\"1\"") && out.contains("\"by_pair\":[[\"1\"]]"),
    msg=out,
  )
  assert_true(@moon-settle.pair_counts_json("{}").contains("error"))
}
