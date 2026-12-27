///|
test "wire encoding: large totals keep every digit and invalid forms fail closed" {
  let input =
    #|{"window":2,"max_parts":2,"budget":5000,"credits":[],"batches":[
    #|{"id":"A","account":"shop","currency":"EUR","gross":"9000000000000000","refund":"0","fee":"0","day":0},
    #|{"id":"B","account":"shop","currency":"EUR","gross":"9000000000000000","refund":"0","fee":"1","day":0}]}
  let response = @moon-settle.reconcile_json(input)
  assert_true(response.contains("-17999999999999999"), msg=response)
  for
    bad in [
      "{}",
      "{",
      input.replace(old="5000", new="5000.00000000000000001"),
      input.replace(old="5000", new="1,\"budget\":2"),
      input.replace(old="5000", new="1,\"other\":2"),
      input.replace(old="\"1\"", new="1"),
      input.replace(old="\"1\"", new="\"01\""),
      input.replace(old="\"1\"", new="\"0x01\""),
      input.replace(old="EUR", new="EuR"),
    ] {
    assert_true(@moon-settle.reconcile_json(bad).contains("\"error\""), msg=bad)
  }
}

///|
test "strict document schema, range checks and exact witness encoding" {
  let valid =
    #|{"window":2,"max_parts":2,"budget":5000,
    #|"batches":[{"id":"A","account":"Z","currency":"EUR","gross":"10","refund":"2","fee":"1","day":0}],
    #|"credits":[{"id":"B","account":"Z","currency":"EUR","amount":"7","day":2}]}
  let out = @moon-settle.reconcile_json(valid)
  assert_true(
    out.contains("\"status\":\"unique\"") && out.contains("\"amount\":\"7\""),
  )
  let limit = @moon-settle.reconcile_json(valid.replace(old="5000", new="1"))
  assert_true(
    limit.contains("\"status\":\"limit\"") && limit.contains("\"plans\":[]"),
  )
  for
    invalid in [
      valid.replace(old="5000", new="\"5000\""),
      valid.replace(old="5000", new="5000000000"),
      valid.replace(old="\"credits\"", new="\"receipts\""),
      valid.replace(old="\"day\":2", new="\"day\":2.1"),
      valid.replace(old="\"day\":2", new="\"day\":2,\"other\":1"),
      valid.replace(old="\"account\":\"Z\"", new="\"account\":3"),
      " ".repeat(524289),
    ] {
    assert_true(@moon-settle.reconcile_json(invalid).has_prefix("{\"error\":"))
  }
}

///|
test "wire format preserves both competing assignments" {
  let raw =
    #|{"window":1,"max_parts":1,"budget":5000,
    #|"batches":[{"id":"A","account":"Z","currency":"EUR","gross":"7","refund":"0","fee":"0","day":0},
    #|           {"id":"B","account":"Z","currency":"EUR","gross":"7","refund":"0","fee":"0","day":0}],
    #|"credits":[{"id":"X","account":"Z","currency":"EUR","amount":"7","day":1},
    #|           {"id":"Y","account":"Z","currency":"EUR","amount":"7","day":1}]}
  let out = @moon-settle.reconcile_json(raw)
  assert_true(out.contains("\"status\":\"ambiguous\""))
  assert_true(out.contains("\"batches\":[\"A\"],\"credits\":[\"X\"]"))
  assert_true(out.contains("\"batches\":[\"A\"],\"credits\":[\"Y\"]"))
}

///|
test "reopening a report ignores forged results and enforces the input contract" {
  let input =
    #|{"window":3,"max_parts":3,"budget":5000,
    #| "batches":[],"credits":[{"id":"x","account":"a","currency":"EUR","amount":"30","day":2}]}
  let fake = "{\"input\":\{input},\"output\":{\"status\":\"unique\"}}"
  let fresh = @moon-settle.read_request(fake)
  assert_true(fresh == @moon-settle.read_request(input))
  assert_true(
    @moon-settle.reconcile_json(fresh).contains("\"status\":\"impossible\""),
  )
  assert_true(@moon-settle.reconcile_json(fake).contains("\"error\""))
  for
    bad in [
      fake.replace(old="5000", new="1,\"budget\":5000"),
      fake.replace(old="5000", new="0"),
      fake.replace(old="\"30\"", new="30"),
    ] {
    assert_true(@moon-settle.read_request(bad).contains("\"error\""))
  }
}

///|
test "the larger evidence file allowance does not apply to bare requests" {
  let raw = " ".repeat(524289) + "{}"
  assert_true(@moon-settle.read_request(raw).contains("request too large"))
}

///|
test "the minimum lag is a JSON integer for late arrivals and null otherwise" {
  let input =
    #|{"window":3,"max_parts":2,"budget":50000,
    #|"batches":[{"id":"S","account":"A","currency":"CNY","day":1,"gross":"5","refund":"0","fee":"0"}],
    #|"credits":[{"id":"C","account":"A","currency":"CNY","day":5,"amount":"5"}]}
  let late = @moon-settle.reconcile_json(input)
  assert_true(late.contains("\"min_window\":4"), msg=late)
  for day in ["0", "4"] {
    let other = @moon-settle.reconcile_json(
      input.replace(old="\"day\":5", new="\"day\":\{day}"),
    )
    assert_true(other.contains("\"min_window\":null"), msg=other)
  }
}

///|
test "input error codes identify the failure stage without interpreting row IDs" {
  let raw =
    #|{"batches":[{"id":"links[0]: unknown credit ID","account":"A","currency":"USD","day":1,"gross":"5","refund":"0","fee":"0"}],
    #|"credits":[{"id":"T","account":"A","currency":"USD","day":1,"amount":"5"}],"window":1,"max_parts":1,"budget":1}
  let rows = raw.replace(old="USD", new="usd")
  let links = raw.replace(
    old="\"window\":1",
    new="\"window\":1,\"links\":[{\"batch\":\"bad\",\"credit\":\"T\",\"required\":true}]",
  )
  for
    (input, code) in [
      ("{", "invalid_json"),
      ("{}", "invalid_shape"),
      (" ".repeat(2097153), "too_large"),
      (rows, "invalid_rows"),
      (links, "invalid_links"),
      (raw.replace(old="\"budget\":1", new="\"budget\":0"), "invalid_policy"),
    ] {
    for
      error in [
        @moon-settle.reconcile_json(input),
        @moon-settle.pair_counts_json(input),
        @moon-settle.read_request(input),
      ] {
      assert_true(
        error.has_prefix("{\"error\":") &&
        error.contains("\"code\":\"\{code}\""),
        msg=error,
      )
    }
  }
  assert_true(
    @moon-settle.reconcile_json(raw, focus="absent").contains(
      "\"code\":\"invalid_focus\"",
    ),
  )
  assert_true(
    @moon-settle.pair_counts_json(
      raw.replace(old="\"max_parts\":1", new="\"max_parts\":2"),
    ).contains("\"code\":\"count_scope\""),
  )
}

///|
test "policy errors precede row errors and operation-specific restrictions" {
  let invalid =
    #|{"batches":[],"credits":[],"window":0,"max_parts":2,"budget":0}
  for
    (input, expected) in [
      (invalid, "invalid_policy"),
      (invalid.replace(old="\"budget\":0", new="\"budget\":1"), "invalid_rows"),
    ] {
    let error = @moon-settle.read_request(input)
    assert_true(error.contains(expected))
    assert_eq(@moon-settle.reconcile_json(input, focus="unknown"), error)
    assert_eq(@moon-settle.pair_counts_json(input), error)
  }
}
