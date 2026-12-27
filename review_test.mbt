///|
test "six plans, then two, then one or none after receipt checks" {
  let p = { ..policy, max_parts: 1, budget: 1, }
  let bs = [batch("b", 5L), batch("c", 5L), batch("a", 5L), batch("d", 8L)]
  let cs = [credit("z", 5L), credit("x", 5L), credit("y", 5L), credit("w", 8L)]
  guard @moon-settle.review_pairs(bs, cs, p) is Ok(six) else { fail("six") }
  assert_true(@moon-settle.pair_counts(bs, cs, p) == Ok(six.counts))
  assert_eq(six.counts.total, 6L)
  assert_eq(six.choices.length(), 9)
  for i, c in six.choices {
    assert_eq(c.batch, ["a", "b", "c"][i / 3])
    assert_eq(c.credit, ["x", "y", "z"][i % 3])
    assert_true(c.confirmed == 2L && c.excluded == 4L)
  }
  let fact : @moon-settle.Link = { batch: "a", credit: "x", required: true, }
  guard @moon-settle.review_pairs(bs, cs, p, links=[fact]) is Ok(two) else {
    fail("two")
  }
  assert_eq(two.counts.total, 2L)
  assert_eq(two.choices.length(), 4)
  assert_true(
    two.choices.all(c => {
      c.batch != "a" && c.credit != "x" && c.confirmed == 1L && c.excluded == 1L
    }),
  )
  let other : @moon-settle.Link = { batch: "b", credit: "y", required: false, }
  guard @moon-settle.review_pairs(bs, cs, p, links=[fact, other]) is Ok(one) else {
    fail("one")
  }
  assert_true(one.counts.total == 1L && one.choices.is_empty())
  guard @moon-settle.review_pairs(bs, cs, p, links=[
      fact,
      { ..fact, credit: "y", },
    ])
    is Ok(none) else {
    fail("none")
  }
  assert_true(none.counts.total == 0L && none.choices.is_empty())
}

///|
test "a balanced question beats both three-to-one and one-to-three splits" {
  let p = { ..policy, max_parts: 1, }
  let bs = Array::makei(4, i => batch("b\{i}", 1L))
  let cs = Array::makei(4, i => credit("c\{i}", 1L))
  let links : Array[@moon-settle.Link] = []
  for (i, j) in [(0, 1), (0, 3), (1, 0), (1, 2), (2, 0), (2, 1)] {
    links.push({ batch: bs[i].id, credit: cs[j].id, required: false, })
  }
  guard @moon-settle.review_pairs(bs, cs, p, links~) is Ok(result) else {
    fail("valid graph")
  }
  assert_eq(result.counts.total, 4L)
  assert_eq(result.choices.length(), 10)
  assert_true(
    result.choices[0] ==
    { batch: "b2", credit: "c2", confirmed: 2L, excluded: 2L, },
  )
  assert_true(
    result.choices[1] ==
    { batch: "b2", credit: "c3", confirmed: 2L, excluded: 2L, },
  )
  assert_true(
    result.choices[2] ==
    { batch: "b0", credit: "c0", confirmed: 3L, excluded: 1L, },
  )
  assert_true(
    result.choices[3] ==
    { batch: "b0", credit: "c2", confirmed: 1L, excluded: 3L, },
  )
  for c in result.choices {
    for required in [true, false] {
      let facts = links + [{ batch: c.batch, credit: c.credit, required, }]
      guard @moon-settle.pair_counts(bs, cs, p, links=facts) is Ok(checked) else {
        fail("unresolved pair")
      }
      assert_eq(checked.total, if required { c.confirmed } else { c.excluded })
    }
  }
  bs.rev_in_place()
  cs.rev_in_place()
  links.rev_in_place()
  guard @moon-settle.review_pairs(bs, cs, p, links~) is Ok(reordered) else {
    fail("reordered graph")
  }
  assert_true(reordered.choices == result.choices)
  assert_eq(reordered.counts.by_pair[3][3], 3L)
  assert_eq(reordered.counts.by_pair[0][0], 1L)
}

///|
test "review ranks the entire request and retains exact 16 factorial counts" {
  let p = { ..policy, max_parts: 1, }
  let bs = Array::makei(16, i => batch("b\{i}", 1L))
  let cs = Array::makei(16, i => credit("c\{i}", 1L))
  guard @moon-settle.review_pairs(bs, cs, p) is Ok(r) else { fail("cap") }
  assert_eq(r.counts.total, 20922789888000L)
  assert_eq(r.choices.length(), 256)
  assert_true(
    r.choices.all(c => {
      c.confirmed == 1307674368000L && c.excluded == 19615115520000L
    }),
  )
  bs.push(batch("extra", 1L))
  assert_true(@moon-settle.review_pairs(bs, cs, p) is Err(_))
}

///|
test "review JSON adds sorted choices without changing counts or errors" {
  let raw =
    #|{"window":1,"max_parts":1,"budget":1,
    #|"batches":[{"id":"b","account":"A","currency":"USD","day":0,"gross":"1","refund":"0","fee":"0"},
    #|{"id":"a","account":"A","currency":"USD","day":0,"gross":"1","refund":"0","fee":"0"}],
    #|"credits":[{"id":"y","account":"A","currency":"USD","day":0,"amount":"1"},
    #|{"id":"x","account":"A","currency":"USD","day":0,"amount":"1"}]}
  let out = @moon-settle.review_pairs_json(raw)
  let counts = @moon-settle.pair_counts_json(raw)
  assert_true(
    out.has_prefix(
      "{\"counts\":\{counts},\"choices\":[{\"batch\":\"a\",\"credit\":\"x\",\"confirmed\":\"1\",\"excluded\":\"1\"}",
    ),
  )
  let with_fact = raw.replace(
    old="\"budget\":1",
    new="\"budget\":1,\"links\":[{\"batch\":\"b\",\"credit\":\"y\",\"required\":true}]",
  )
  assert_true(
    @moon-settle.review_pairs_json(with_fact).contains("\"choices\":[]"),
  )
  for
    bad in [
      "{",
      "{}",
      raw.replace(old="\"max_parts\":1", new="\"max_parts\":2"),
      raw.replace(old="\"budget\":1", new="\"budget\":0"),
      with_fact.replace(old="\"batch\":\"b\"", new="\"batch\":\"unknown\""),
    ] {
    let error = @moon-settle.review_pairs_json(bad)
    assert_true(error.contains("\"error\""))
    assert_eq(error, @moon-settle.pair_counts_json(bad))
  }
}
