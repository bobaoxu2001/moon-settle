///|
test "a locally feasible group can strand the remaining rows" {
  let options = [[0, 2], [0, 3], [1, 2]]
  assert_true(
    covers([0, 1, 2, 3], incident(4, options), options, { left: 100, }) ==
    Some([[2, 1]]),
  )
  assert_true(
    covers([0, 1, 2, 3], incident(4, [[0, 2], [1, 2]]), [[0, 2], [1, 2]], {
      left: 100,
    }) ==
    Some([]),
  )
}

///|
test "a partial uniqueness proof is discarded upon exhaustion" {
  let options = [[0, 2], [0, 3], [1, 2], [1, 3]]
  assert_true(
    covers([0, 1, 2, 3], incident(4, options), options, { left: 3, }) is None,
  )
  assert_true(
    covers([0, 1, 2, 3], incident(4, options), options, { left: 100, }) ==
    Some([[0, 3], [1, 2]]),
  )
}
