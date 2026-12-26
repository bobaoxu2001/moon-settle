///|
fn line(id : String, amount : Int64, day~ : Int32 = 0) -> Row {
  { id, amount, day, }
}

///|
let sample : Policy = { window: 2, max_parts: 2, budget: 500, }

///|
test "stars: pair once, merge, split, inclusive lag, no early credit" {
  let rows = [
    line("A", 40L, day=1),
    line("B", 60L, day=1),
    line("C", 100L, day=1),
    line("a", 40L, day=3),
    line("b", 60L, day=1),
    line("c", 100L, day=2),
    line("d", 40L, day=0),
    line("e", 60L, day=4),
  ]
  assert_true(
    candidates(
      rows,
      3,
      day_index(rows, 0, 3),
      day_index(rows, 3, rows.length()),
      sample,
      { left: 500, },
    ) ==
    Some([[0, 3], [1, 4], [2, 3, 4], [2, 5], [5, 0, 1]]),
  )
  assert_true(
    candidates(
      rows,
      3,
      day_index(rows, 0, 3),
      day_index(rows, 3, rows.length()),
      { ..sample, max_parts: 1, },
      { left: 500, },
    ) ==
    Some([[0, 3], [1, 4], [2, 5]]),
  )
  assert_true(
    candidates(
      rows,
      3,
      day_index(rows, 0, 3),
      day_index(rows, 3, rows.length()),
      sample,
      { left: 2, },
    )
    is None,
  )
}

///|
test "same amounts yield separate witnesses, with no permutation duplicates" {
  let rows = [line("x", 6L), line("a", 3L), line("b", 3L), line("c", 3L)]
  assert_true(
    candidates(rows, 1, [0], [1, 2, 3], sample, { left: 500, }) ==
    Some([[0, 1, 2], [0, 1, 3], [0, 2, 3]]),
  )
}
