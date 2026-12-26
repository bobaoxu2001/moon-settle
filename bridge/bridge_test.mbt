///|
test "bridge decodes two tables and always recomputes a saved report" {
  let raw = @bridge.read_csv(
    "id,account,currency,day,gross,refund,fee\nB,A,CNY,2,120,15,5", "id,account,currency,day,amount\nC,A,CNY,4,100",
    2, 1, 100,
  )
  let forged = "{\"input\":" + raw + ",\"output\":{\"reports\":[]}}"
  let restored = @bridge.read_request(forged)
  assert_eq(restored, raw)
  let result = @bridge.settle(restored)
  assert_true(result.contains("\"status\":\"unique\""))
  assert_true(result.contains("\"expected\":\"100\""))
}

///|
test "a stale focus ID cannot silently select a default witness" {
  let raw = @bridge.read_csv(
    "id,account,currency,day,gross,refund,fee\nB,A,CNY,1,120,15,5", "id,account,currency,day,amount\nC,A,CNY,1,100",
    2, 1, 100,
  )
  assert_true(@bridge.illustrate(raw, "absent").contains("unknown batch ID"))
  assert_eq(@bridge.illustrate(raw, "B"), @bridge.settle(raw))
}
