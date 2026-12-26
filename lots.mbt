///|
/// If the longer side consists entirely of equal lots, and every amount
/// on the shorter side is at least one lot, the direction is forced.
/// Preconditions: equal totals, and the date-prefix check has passed.
/// Expand each center into amount/lot consecutive slots in date order.
/// Equal-size slots within the SAME center are interchangeable. Only
/// exchanges across center boundaries can yield a distinct assignment.
fn ordered_lots(
  rows : Array[Row],
  split : Int32,
  left : Array[Int32],
  right : Array[Int32],
  policy : Policy,
  fuel : Fuel,
  audit : Audit,
) -> (Status, Array[Array[Group]], Diagnosis)? {
  if left.length() == right.length() {
    return None
  }
  let merge = left.length() > right.length()
  let (lots, centers) = if merge { (left, right) } else { (right, left) }
  let unit = rows[lots[0]].amount
  if lots.any(i => rows[i].amount != unit) ||
    centers.any(i => rows[i].amount < unit) {
    return None
  }
  fn fits(center : Int32, leaf : Int32) -> Bool {
    let lag = if merge {
      rows[center].day - rows[leaf].day
    } else {
      rows[leaf].day - rows[center].day
    }
    lag >= 0 && lag <= policy.window
  }
  let mut pos = 0
  let mut swap = None
  let groups : Array[Array[Int32]] = []
  for k, center in centers {
    if !fuel.take() {
      return Some((Limit, [], reason("budget")))
    }
    let amount = rows[center].amount
    if amount % unit != 0L || amount / unit > policy.max_parts.to_int64() {
      return Some((Impossible, [], affected("amount", rows, split, [center])))
    }
    let count = (amount / unit).to_int()
    audit.marks.push("forced")
    if k > 0 {
      if swap is None && !fuel.take() {
        return Some((Limit, [], reason("budget")))
      }
      if fits(centers[k - 1], lots[pos]) && fits(center, lots[pos - 1]) {
        audit.marks[k - 1] = "variable"
        audit.marks[k] = "variable"
        if swap is None ||
          center == audit.focus ||
          groups[k - 1].contains(audit.focus) ||
          lots[pos:pos + count].contains(audit.focus) {
          swap = Some(k)
        }
      }
    }
    let group = [center]
    for i in pos..<(pos + count) {
      if !fuel.take() {
        return Some((Limit, [], reason("budget")))
      }
      group.push(lots[i])
    }
    groups.push(group)
    pos += count
  }
  let plan = groups.map(g => explain(rows, split, g))
  guard swap is Some(k) else { return Some((Unique, [plan], reason("unique"))) }
  let a = groups[k - 1]
  let b = groups[k]
  let last = a.length() - 1
  let temp = a[last]
  a[last] = b[1]
  b[1] = temp
  let other = plan.copy()
  other[k - 1] = explain(rows, split, a)
  other[k] = explain(rows, split, b)
  Some((Ambiguous, [plan, other], affected("ambiguous", rows, split, a + b)))
}
