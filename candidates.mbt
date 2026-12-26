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
/// Enumerate a star around every singleton. For one-to-one, the batch is
/// always the center, so reversing a pair never creates false ambiguity.
/// None means the candidate list is incomplete and must be discarded.
fn candidates(
  rows : Array[Row],
  split : Int32,
  policy : Policy,
  fuel : Fuel,
) -> Array[Array[Int32]]? {
  let out = []
  for center, row in rows {
    let is_batch = center < split
    if !is_batch && (policy.max_parts == 1 || split < 2) {
      break
    }
    let start = if is_batch { split } else { 0 }
    let stop = if is_batch { rows.length() } else { split }
    let picked = [center]
    let eligible = []
    for i in start..<stop {
      if !fuel.take() {
        return None
      }
      let other = rows[i]
      let lag = if is_batch { other.day - row.day } else { row.day - other.day }
      if lag >= 0 &&
        lag <= policy.window &&
        other.amount <= row.amount &&
        (is_batch || other.amount < row.amount) {
        eligible.push(i)
      }
    }
    // Positive amounts make overshoot pruning sound. Increasing indices
    // generate each combination once without considering permutations.
    fn choose(offset : Int32, remaining : Int64) -> Bool {
      for k in offset..<eligible.length() {
        if !fuel.take() {
          return false
        }
        let index = eligible[k]
        let rest = remaining - rows[index].amount
        if rest < 0L {
          continue
        }
        picked.push(index)
        if rest == 0L {
          out.push(picked.copy())
        } else if picked.length() <= policy.max_parts && !choose(k + 1, rest) {
          return false
        }
        ignore(picked.pop())
      }
      true
    }
    if !choose(0, row.amount) {
      return None
    }
  }
  Some(out)
}
