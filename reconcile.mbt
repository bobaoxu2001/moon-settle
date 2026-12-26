///|
/// A group links one or more processor IDs to one or more bank IDs.
/// At least one side is a singleton. Amount is the shared total in minor units.
#derive(Debug, Eq, ToJson)
pub(all) struct Group {
  batches : Array[String]
  credits : Array[String]
  amount : Int64
}

///|
#derive(Debug, Eq)
pub(all) enum Status {
  Unique
  Ambiguous
  Impossible
  Limit
}

///|
/// Delta is received minus expected. Plans holds zero, one, or two
/// complete witnesses. A Limit result never exposes partial assignments.
#derive(Debug, Eq)
pub(all) struct Report {
  account : String
  currency : String
  expected : Int64
  received : Int64
  delta : Int64
  steps : Int32
  diagnosis : Diagnosis
  status : Status
  plans : Array[Array[Group]]
}

///|
fn explain(rows : Array[Row], split : Int32, group : Array[Int32]) -> Group {
  let batches = []
  let credits = []
  for i in group {
    if i < split {
      batches.push(rows[i].id)
    } else {
      credits.push(rows[i].id)
    }
  }
  batches.sort()
  credits.sort()
  { batches, credits, amount: rows[group[0]].amount, }
}

///|
fn solve(
  rows : Array[Row],
  split : Int32,
  policy : Policy,
  fuel : Fuel,
) -> (Status, Array[Array[Group]], Diagnosis) {
  let left = day_index(rows, 0, split)
  let right = day_index(rows, split, rows.length())
  if timing_failure(rows, split, left, right, policy.window) is Some(issue) {
    return (Impossible, [], issue)
  }
  if ordered_pairs(rows, split, policy, fuel) is Some(answer) {
    return answer
  }
  if ordered_lots(rows, split, left, right, policy, fuel) is Some(answer) {
    return answer
  }
  guard candidates(rows, split, left, right, policy, fuel) is Some(groups) else {
    return (Limit, [], reason("budget"))
  }
  let links = incident(rows.length(), groups)
  let orphan = []
  for i, options in links {
    if options.is_empty() {
      orphan.push(i)
    }
  }
  if !orphan.is_empty() {
    return (Impossible, [], affected("amount", rows, split, orphan))
  }
  let parts = components(links, groups)
  // No group crosses a component, so every component must balance.
  for part in parts {
    let mut delta = 0L
    for r in part {
      delta += if r < split { -rows[r].amount } else { rows[r].amount }
    }
    if delta != 0L {
      return (Impossible, [], affected("conflict", rows, split, part))
    }
  }
  let first = []
  let second = []
  let changed = Array::make(rows.length(), false)
  let mut multiple = false
  for part in parts {
    guard covers(part, links, groups, fuel) is Some(found) else {
      return (Limit, [], reason("budget"))
    }
    if found.is_empty() {
      return (Impossible, [], affected("conflict", rows, split, part))
    }
    first.append(found[0][:])
    // A second global plan needs to differ in only one component.
    // Still require a complete solution for every remaining component.
    if !multiple && found.length() == 2 {
      multiple = true
      second.append(found[1][:])
      let selected = Array::make(groups.length(), false)
      for g in found[1] {
        selected[g] = true
      }
      for g in found[0] {
        if !selected[g] {
          for i in groups[g] {
            changed[i] = true
          }
        }
      }
    } else {
      second.append(found[0][:])
    }
  }
  let plan = first.map(i => explain(rows, split, groups[i]))
  if !multiple {
    return (Unique, [plan], reason("unique"))
  }
  let ids = []
  for i, diff in changed {
    if diff {
      ids.push(i)
    }
  }
  (
    Ambiguous,
    [plan, second.map(i => explain(rows, split, groups[i]))],
    affected("ambiguous", rows, split, ids),
  )
}

///|
priv struct Bucket {
  left : Array[Row]
  right : Array[Row]
}

///|
fn Bucket::report(
  self : Bucket,
  account : String,
  currency : String,
  policy : Policy,
) -> Report {
  let expected = self.left.fold(init=0L, (a, b) => a + b.amount)
  let received = self.right.fold(init=0L, (a, c) => a + c.amount)
  let fuel : Fuel = { left: policy.budget, }
  let (status, plans, diagnosis) = if expected != received {
    (Status::Impossible, [], reason("delta"))
  } else {
    self.left.sort_by_key(r => r.id)
    self.right.sort_by_key(r => r.id)
    solve(self.left + self.right, self.left.length(), policy, fuel)
  }
  {
    account,
    currency,
    expected,
    received,
    delta: received - expected,
    steps: policy.budget - fuel.left,
    status,
    diagnosis,
    plans,
  }
}

///|
/// Require full coverage independently per account and currency. Windows
/// apply to each batch-credit edge, including every member of a merge.
/// Input ordering does not affect the result, even under a tight budget.
pub fn reconcile(
  batches : Array[Batch],
  credits : Array[Credit],
  policy : Policy,
) -> Result[Array[Report], String] {
  if validate(batches, credits, policy) is Err(reason) {
    return Err(reason)
  }
  let buckets : Map[(String, String), Bucket] = Map([])
  fn bucket(key : (String, String)) -> Bucket {
    if buckets.get(key) is Some(b) {
      return b
    }
    let b = { left: [], right: [], }
    buckets[key] = b
    b
  }
  for b in batches {
    guard b.net() is Ok(amount) else { return Err("invalid net") }
    bucket((b.account, b.currency)).left.push({ id: b.id, day: b.day, amount, })
  }
  for c in credits {
    bucket((c.account, c.currency)).right.push({
      id: c.id,
      day: c.day,
      amount: c.amount,
    })
  }
  let keys = buckets.keys().to_array()
  keys.sort()
  Ok(keys.map(key => buckets[key].report(key.0, key.1, policy)))
}
