///|
let p : @settle.Policy = { window: 3, max_parts: 2, budget: 50000, }

///|
let batches = "id,account,currency,day,gross,refund,fee"

///|
let credits = "id,account,currency,day,amount"

///|
test "BOM, CRLF, escaped quotes, commas and non-ASCII IDs survive import" {
  let src = "\ufeff" +
    batches +
    "\r\n\"甲,1\",\"店\"\"铺🔖\",CNY,0001,100,3,2\r\n"
  let bank = "\ufeff" + credits + "\n\"首,行\",\"店\"\"铺🔖\",CNY,4,95"
  let result = @csv.read_csv(src, bank, p)
  let expected =
    #|{"window":3,"max_parts":2,"budget":50000,
    #|"batches":[{"id":"甲,1","account":"店\"铺🔖","currency":"CNY","day":1,"gross":"100","refund":"3","fee":"2"}],
    #|"credits":[{"id":"首,行","account":"店\"铺🔖","currency":"CNY","day":4,"amount":"95"}]}
  assert_eq(result, @settle.read_request(expected))
  assert_true(@settle.reconcile_json(result).contains("\"status\":\"unique\""))
}

///|
test "header-only files allow one empty side, preserve exact amounts" {
  let left = batches + "\nB,A,USD,0,9000000000000000,0,0"
  let right = credits + "\nC,A,USD,0,9000000000000000\n"
  assert_true(@csv.read_csv(left, credits, p).contains("\"credits\":[]"))
  let one = @csv.read_csv(batches + "\n", right, p)
  assert_true(
    one.contains("\"batches\":[]") && one.contains("\"9000000000000000\""),
  )
  assert_true(@csv.read_csv(batches, credits, p).contains("\"error\""))
}

///|
test "reject malformed headers, fields, blank lines, quotes and multiline records" {
  for bad in ["", "\ufeff", "account,id,currency,day,amount", batches] {
    assert_true(@csv.read_csv(batches, bad, p).contains("credits: line 1"))
  }
  for
    row in [
      "\n", "1,A,USD,1", "1,A,USD,1,2,", "1,,USD,1,2", "1,\"A\"x,USD,1,2", "1,A\",USD,1,2",
      "1,\"A\nB\",USD,1,2", "1,A,USD,1,2\r", "1,A\u2028B,USD,1,2", "1,A,USD,1.2,2",
      "1,A,USD,-1,2", "1,A,USD,4294967297,2", "1,A,USD,1,2.0", "1,A,USD,1,01", "1,A,USD,1,0",
      "1,A,usd,1,2", "1,A,USD,1000001,2",
    ] {
    let result = @csv.read_csv(batches, credits + "\n" + row, p)
    assert_true(result.contains("credits: line 2"), msg=result)
  }
}

///|
test "core validation failures name the file and physical row" {
  let left = batches + "\nB,A,USD,0,20,1,1"
  let bank = credits + "\nC1,A,USD,1,8\nC2,A,USD,1,10"
  let duplicate = @csv.read_csv(left, bank + "\nC1,A,USD,1,3", p)
  assert_true(
    duplicate.contains("credits: line 4") && duplicate.contains("duplicate"),
  )
  let bad = @csv.read_csv(left + "\nD,A,USD,1,20,20,0", bank, p)
  assert_true(
    bad.contains("batches: line 3") && bad.contains("non-positive net"),
  )
  assert_true(
    @csv.read_csv(left, bank, { ..p, budget: 0, }).contains("policy:"),
  )
}

///|
test "cap raw input and combined rows without dropping or rounding records" {
  let large = "x".repeat(524289)
  assert_true(
    @csv.read_csv(large, credits, p).contains("batches: file too large"),
  )
  assert_true(
    @csv.read_csv(batches, large, p).contains("credits: file too large"),
  )
  let full = credits + Array::makei(255, i => "\nC\{i},A,USD,0,1").join("")
  let left = batches + "\nB,A,USD,0,255,0,0"
  assert_true(@csv.read_csv(left, full, p).contains("C254"))
  assert_true(
    @csv.read_csv(left, full + "\nC255,A,USD,0,1", p).contains(
      "credits: line 257",
    ),
  )
}

///|
test "batch syntax errors use physical lines and never hide invalid policy" {
  let bad_header = "\ufeff\ufeff" + batches
  assert_true(@csv.read_csv(bad_header, credits, p).contains("batches: line 1"))
  let start = "\ufeff" + batches + "\r\nB,A,USD,1,5,0,0\r\n"
  for
    row in [
      "D,A,USD,2,5,0",
      "D,A,USD,2,5,0,0,",
      "D,A,USD,2,5,0,\"0",
      "D,A,USD,2,5,0," + "1".repeat(129),
    ] {
    let result = @csv.read_csv(start + row, credits, p)
    assert_true(result.contains("batches: line 3"), msg=result)
  }
  for invalid in [{ ..p, window: -1, }, { ..p, max_parts: 7, }] {
    let result = @csv.read_csv(bad_header, credits, invalid)
    assert_true(
      result.contains("policy:") && !result.contains("line 1"),
      msg=result,
    )
  }
}
