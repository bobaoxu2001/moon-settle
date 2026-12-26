///|
/// An explanation of the classification, scoped to this account and currency.
/// The IDs identify a witness to the issue, not necessarily its root cause.
#derive(Debug, Eq)
pub(all) struct Diagnosis {
  code : String
  batches : Array[String]
  credits : Array[String]
  min_window : Int32?
}

///|
pub impl ToJson for Diagnosis with fn to_json(self) {
  {
    "code": @json.to_json(self.code),
    "batches": @json.to_json(self.batches),
    "credits": @json.to_json(self.credits),
    // Public JSON uses a nullable number. The generic Option codec
    // encodes a present value as a single-element array.
    "min_window": match self.min_window {
      Some(days) => @json.to_json(days)
      None => @json.null
    },
  }
}

///|
fn reason(code : String) -> Diagnosis {
  { code, batches: [], credits: [], min_window: None, }
}

///|
fn affected(
  code : String,
  rows : Array[Row],
  split : Int32,
  indices : Array[Int32],
) -> Diagnosis {
  let result = reason(code)
  for i in indices {
    if i < split {
      result.batches.push(rows[i].id)
    } else {
      result.credits.push(rows[i].id)
    }
  }
  result.batches.sort()
  result.credits.sort()
  result
}

///|
/// Relax the group restrictions and let each minor unit move independently.
/// Match the kth unit on each side in date order. At every k, a bank unit
/// arriving before the kth batch unit proves an early-credit prefix. A lag
/// of d means the first k batch units cannot all post within fewer than d
/// days. These are necessary conditions for every legal assignment.
fn timing_failure(
  rows : Array[Row],
  split : Int32,
  left : Array[Int32],
  right : Array[Int32],
  window : Int32,
) -> Diagnosis? {
  let mut i = 0
  let mut j = 0
  let mut a = 0L
  let mut b = 0L
  let mut worst = window
  let mut pair = None
  while i < left.length() && j < right.length() {
    let l = rows[left[i]]
    let r = rows[right[j]]
    if a == 0L {
      a = l.amount
    }
    if b == 0L {
      b = r.amount
    }
    let lag = r.day - l.day
    if lag < 0 {
      return Some(affected("window", rows, split, [left[i], right[j]]))
    }
    if lag > worst {
      worst = lag
      pair = Some((left[i], right[j]))
    }
    let moved = a.min(b)
    a -= moved
    b -= moved
    if a == 0L {
      i += 1
    }
    if b == 0L {
      j += 1
    }
  }
  match pair {
    None => None
    Some((x, y)) => {
      let issue = affected("window", rows, split, [x, y])
      Some({ ..issue, min_window: Some(worst), })
    }
  }
}
