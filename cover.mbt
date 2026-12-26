///|
/// Row -> group IDs. A group connects all its rows into the same component.
fn incident(size : Int32, choices : Array[Array[Int32]]) -> Array[Array[Int32]] {
  let links : Array[Array[Int32]] = Array::makei(size, _ => [])
  for index, group in choices {
    for r in group {
      links[r].push(index)
    }
  }
  links
}

///|
/// Visit each incidence at most twice. Solving disconnected components
/// separately avoids the Cartesian product of unrelated assignments.
fn components(
  links : Array[Array[Int32]],
  choices : Array[Array[Int32]],
) -> Array[Array[Int32]] {
  let seen = Array::make(links.length(), false)
  let used = Array::make(choices.length(), false)
  let parts = []
  for start in 0..<links.length() {
    if seen[start] {
      continue
    }
    seen[start] = true
    let rows = [start]
    let mut cursor = 0
    while cursor < rows.length() {
      for g in links[rows[cursor]] {
        if used[g] {
          continue
        }
        used[g] = true
        for i in choices[g] {
          if !seen[i] {
            seen[i] = true
            rows.push(i)
          }
        }
      }
      cursor += 1
    }
    parts.push(rows)
  }
  parts
}

///|
/// Find up to two exact covers within one connected component. None
/// means a search limit, Some([]) means a proven contradiction.
fn covers(
  order : Array[Int32],
  by_row : Array[Array[Int32]],
  choices : Array[Array[Int32]],
  fuel : Fuel,
  exclude~ : Int32 = -1,
) -> Array[Array[Int32]]? {
  order.sort_by_key(i => (by_row[i].length(), i))
  let used = Array::make(by_row.length(), false)
  let results = []
  let path = []
  fn walk(start : Int32) -> Bool {
    let mut pivot = start
    while pivot < order.length() && used[order[pivot]] {
      pivot += 1
    }
    if pivot == order.length() {
      results.push(path.copy())
      return true
    }
    // Each completion needs exactly one option containing this pivot.
    // Thus a permutation of the same groups cannot become a second witness.
    for option in by_row[order[pivot]] {
      if !fuel.take() {
        return false
      }
      if option == exclude {
        continue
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
      if (exclude >= 0 && !results.is_empty()) || results.length() == 2 {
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
