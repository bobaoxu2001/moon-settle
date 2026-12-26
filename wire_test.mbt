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
