///|
/// A cover contains indices into the candidate list. Two different covers
/// suffice to prove ambiguity. None means uniqueness was never decided.
fn covers(
  size : Int32,
  choices : Array[Array[Int32]],
  fuel : Fuel,
) -> Array[Array[Int32]]? {
  let by_row : Array[Array[Int32]] = Array::makei(size, _ => [])
  for index, group in choices {
    for r in group {
      by_row[r].push(index)
    }
  }
  // A static rarest-first order gives deterministic pivots across branches.
  let order = Array::makei(size, i => i)
  order.sort_by_key(i => (by_row[i].length(), i))
  let used = Array::make(size, false)
  let results = []
  let path = []
  fn walk(start : Int32) -> Bool {
    let mut pivot = start
    while pivot < size && used[order[pivot]] {
      pivot += 1
    }
    if pivot == size {
      results.push(path.copy())
      return true
    }
    // Each completion needs exactly one option containing this pivot.
    // Thus a permutation of the same groups cannot become a second witness.
    for option in by_row[order[pivot]] {
      if !fuel.take() {
        return false
      }
      let members = choices[option]
      if members.any(i => used[i]) {
        continue
      }
      for i in members {
        used[i] = true
      }
      path.push(option)
      if !walk(pivot + 1) {
        return false
      }
      if results.length() == 2 {
        return true
      }
      ignore(path.pop())
      for i in members {
        used[i] = false
      }
    }
    true
  }
  if walk(0) {
    Some(results)
  } else {
    None
  }
}
