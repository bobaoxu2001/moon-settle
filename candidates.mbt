///|
/// A local row index always denotes one source record, even when values tie.
/// Batches occupy [0, split), credits occupy [split, rows.length()).
priv struct Row {
  id : String
  day : Int32
  amount : Int64
}

///|
/// One counter shared by candidate enumeration and exact cover.
priv struct Fuel {
  mut left : Int32
}

///|
fn Fuel::take(self : Fuel) -> Bool {
  if self.left == 0 {
    return false
  }
  self.left -= 1
  true
}

///|
/// A posting-day index restricts scans to one inclusive window. Ties fall
/// back to the canonical row order established by Bucket::report.
fn day_index(rows : Array[Row], start : Int32, stop : Int32) -> Array[Int32] {
  let idx = Array::makei(stop - start, i => start + i)
  idx.sort_by_key(i => (rows[i].day, i))
  idx
}

///|
fn first_day(rows : Array[Row], idx : Array[Int32], day : Int32) -> Int32 {
  let mut lo = 0
  let mut hi = idx.length()
  while lo < hi {
    let mid = (lo + hi) / 2
    if rows[idx[mid]].day < day {
      lo = mid + 1
    } else {
      hi = mid
    }
  }
  lo
}

///|
/// Generate a star around each singleton. A pair is always centered on
/// its batch. The reverse scan only admits strictly smaller parts.
fn candidates(
  rows : Array[Row],
  split : Int32,
  policy : Policy,
  fuel : Fuel,
) -> Array[Array[Int32]]? {
  let out = []
  let left = day_index(rows, 0, split)
  let right = day_index(rows, split, rows.length())
  for center, row in rows {
    let is_batch = center < split
    if !is_batch && (policy.max_parts == 1 || split < 2) {
      break
    }
    let idx = if is_batch { right } else { left }
    let low = if is_batch { row.day } else { row.day - policy.window }
    let high = low + policy.window
    let eligible = []
    for pos in first_day(rows, idx, low)..<idx.length() {
      let index = idx[pos]
      let other = rows[index]
      if other.day > high {
        break
      }
      if !fuel.take() {
        return None
      }
      if (is_batch && other.amount == row.amount) ||
        (policy.max_parts > 1 && other.amount < row.amount) {
        eligible.push(index)
      }
    }
    if eligible.is_empty() {
      continue
    }
    eligible.sort_by_key(i => (rows[i].amount, i))
    let n = eligible.length()
    // Prefix of the largest values, used as a suffix upper bound when
    // at most k picks remain. This is exact because all amounts are positive.
    let upper = [0L]
    for k in 0..<policy.max_parts.min(n) {
      upper.push(upper[k] + rows[eligible[n - k - 1]].amount)
    }
    let picked = [center]
    fn choose(offset : Int32, remaining : Int64, slots : Int32) -> Bool {
      if offset == n || remaining > upper[slots.min(n - offset)] {
        return true
      }
      let mut start = offset
      // For the final slot only exact complements can work. Keep the
      // entire tie range so equal-valued rows still give distinct plans.
      if slots == 1 {
        let mut stop = n
        while start < stop {
          let mid = (start + stop) / 2
          if rows[eligible[mid]].amount < remaining {
            start = mid + 1
          } else {
            stop = mid
          }
        }
      }
      for k in start..<n {
        let index = eligible[k]
        let amount = rows[index].amount
        if amount > remaining {
          break
        }
        if !fuel.take() {
          return false
        }
        picked.push(index)
        if amount == remaining {
          out.push(picked.copy())
        } else if slots > 1 && !choose(k + 1, remaining - amount, slots - 1) {
          return false
        }
        ignore(picked.pop())
      }
      true
    }
    if !choose(0, row.amount, policy.max_parts) {
      return None
    }
  }
  Some(out)
}
