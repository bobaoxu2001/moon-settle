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
  audit_steps : Int32
  stability : Array[String]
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
  facts : Array[Link],
  audit : Audit,
) -> (Status, Array[Array[Group]], Diagnosis) {
  let left = day_index(rows, 0, split)
  let right = day_index(rows, split, rows.length())
  if timing_failure(rows, split, left, right, policy.window) is Some(issue) {
    return (Impossible, [], issue)
  }
  if facts.is_empty() {
    if ordered_pairs(rows, split, policy, fuel, audit) is Some(answer) {
      return answer
    }
    if ordered_lots(rows, split, left, right, policy, fuel, audit)
      is Some(answer) {
      return answer
    }
  }
  let indexed = if facts.is_empty() {
    None
  } else {
    let rules = index_rules(rows, split, facts)
    if constrained_assignment(
        rows, split, left, right, policy, fuel, rules, audit,
      )
      is Some(result) {
      return result
    }
    Some(rules)
  }
  guard candidates(rows, split, left, right, policy, fuel) is Some(raw) else {
    return (Limit, [], reason("budget"))
  }
  let groups = match indexed {
    None => raw
    Some(rules) => raw.filter(g => rules.allows(g))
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
  let pending = []
  let first = []
  // A single component replacement suffices. Retain an alternative
  // touching the requested batch if we prove its group can change.
  let mut replacement = None
  for part in parts {
    guard covers(part, links, groups, fuel) is Some(found) else {
      return (Limit, [], reason("budget"))
    }
    if found.is_empty() {
      return (Impossible, [], affected("conflict", rows, split, part))
    }
    let offset = first.length()
    first.append(found[0][:])
    if found.length() == 1 {
      for _ in found[0] {
        audit.marks.push("forced")
      }
    } else {
      pending.push((part, offset, found[0]))
      let mut preferred = false
      for index in found[0] {
        if found[1].contains(index) {
          audit.marks.push("unknown")
        } else {
          audit.marks.push("variable")
          if groups[index].contains(audit.focus) {
            preferred = true
          }
        }
      }
      if replacement is None || preferred {
        replacement = Some((offset, found[0].length(), found[1]))
      }
    }
  }
  let plan = first.map(i => explain(rows, split, groups[i]))
  if replacement is None {
    return (Unique, [plan], reason("unique"))
  }
  // Only after every component has a witness do we spend spare steps
  // investigating groups shared by the first two local solutions.
  let before = fuel.left
  for (part, offset, base_cover) in pending {
    for j, group in base_cover {
      if audit.marks[offset + j] != "unknown" {
        continue
      }
      if groups[group].any(i => links[i].length() == 1) {
        audit.marks[offset + j] = "forced"
        continue
      }
      if fuel.left == 0 {
        continue
      }
      match covers(part, links, groups, fuel, exclude=group) {
        None => ()
        Some([]) => audit.marks[offset + j] = "forced"
        Some([alternative, ..]) =>
          for k, other in base_cover {
            if !alternative.contains(other) {
              audit.marks[offset + k] = "variable"
              if groups[other].contains(audit.focus) {
                replacement = Some((offset, base_cover.length(), alternative))
              }
            }
          }
      }
    }
  }
  audit.spent = before - fuel.left
  let (begin, count, alternate) = replacement.unwrap()
  let second = first[:begin].to_owned()
  second.append(alternate[:])
  second.append(first[begin + count:])
  let ids = []
  for group in first[begin:begin + count] {
    if !alternate.contains(group) {
      ids.append(groups[group][:])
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
  facts : Array[Link]
}

///|
fn Bucket::report(
  self : Bucket,
  account : String,
  currency : String,
  policy : Policy,
  focus : String,
) -> Report {
  let expected = self.left.fold(init=0L, (a, b) => a + b.amount)
  let received = self.right.fold(init=0L, (a, c) => a + c.amount)
  let fuel : Fuel = { left: policy.budget, }
  self.left.sort_by_key(r => r.id)
  self.right.sort_by_key(r => r.id)
  let selected = self.left.search_by(r => r.id == focus).unwrap_or(-1)
  let audit : Audit = { marks: [], spent: 0, focus: selected, }
  let (status, plans, why) = if expected != received {
    (Status::Impossible, [], reason("delta"))
  } else {
    solve(
      self.left + self.right,
      self.left.length(),
      policy,
      fuel,
      self.facts,
      audit,
    )
  }
  let diagnosis = if status == Impossible &&
    !self.facts.is_empty() &&
    (why.code == "amount" || why.code == "conflict") {
    { ..why, code: "evidence", }
  } else {
    why
  }
  let stability = match status {
    Unique => Array::make(plans[0].length(), "forced")
    Ambiguous => audit.marks
    Impossible | Limit => []
  }
  {
    account,
    currency,
    expected,
    received,
    delta: received - expected,
    steps: policy.budget - fuel.left - audit.spent,
    audit_steps: audit.spent,
    stability,
    status,
    diagnosis,
    plans,
  }
}

///|
/// Require full coverage independently per account and currency. Windows
/// apply to each batch-credit edge, including every member of a merge.
/// To see a second plan changing a particular variable group, set focus
/// to a batch ID in that group. It cannot change the first plan, budget,
/// group labels or verdict. The empty string selects the default witness.
/// Input ordering does not affect the result, even under a tight budget.
pub fn reconcile(
  batches : Array[Batch],
  credits : Array[Credit],
  policy : Policy,
  links~ : Array[Link] = [],
  focus~ : String = "",
) -> Result[Array[Report], String] {
  match reconcile_checked(batches, credits, policy, links, focus) {
    Ok(value) => Ok(value)
    Err((msg, _)) => Err(msg)
  }
}

///|
fn reconcile_checked(
  batches : Array[Batch],
  credits : Array[Credit],
  policy : Policy,
  links : Array[Link],
  focus : String,
) -> Result[Array[Report], (String, String)] {
  if validate_input(batches, credits, policy, links) is Err(failure) {
    return Err(failure)
  }
  if !focus.is_empty() && !batches.any(b => b.id == focus) {
    return Err(("focus: unknown batch ID", "invalid_focus"))
  }
  let buckets : Map[(String, String), Bucket] = Map([])
  fn bucket(key : (String, String)) -> Bucket {
    if buckets.get(key) is Some(b) {
      return b
    }
    let b = { left: [], right: [], facts: [], }
    buckets[key] = b
    b
  }
  for b in batches {
    guard b.net() is Ok(amount) else {
      return Err(("invalid net", "invalid_rows"))
    }
    bucket((b.account, b.currency)).left.push({ id: b.id, day: b.day, amount, })
  }
  for c in credits {
    bucket((c.account, c.currency)).right.push({
      id: c.id,
      day: c.day,
      amount: c.amount,
    })
  }
  if !links.is_empty() {
    let by_id : Map[String, Bucket] = Map([])
    for b in batches {
      by_id[b.id] = buckets[(b.account, b.currency)]
    }
    for link in links {
      by_id[link.batch].facts.push(link)
    }
  }
  let keys = buckets.keys().to_array()
  keys.sort()
  Ok(keys.map(key => buckets[key].report(key.0, key.1, policy, focus)))
}
