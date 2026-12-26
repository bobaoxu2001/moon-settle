///|
/// Verify a complete assignment against the original inputs, in any order.
/// For a single report, pass only its account and currency's source rows.
/// For a whole request, concatenate one complete plan from every bucket.
///
/// Success proves feasibility only. This checks the policy including the
/// budget's range, but never spends search steps or attempts to prove
/// uniqueness. An error describes the first failure. Group and member
/// indices are zero-based. Neither the source rows nor the plan are mutated.
pub fn verify_plan(
  batches : Array[Batch],
  credits : Array[Credit],
  policy : Policy,
  plan : Array[Group],
  links~ : Array[Link] = [],
) -> Result[Unit, String] {
  if validate(batches, credits, policy) is Err(reason) {
    return Err(reason)
  }
  if check_links(batches, credits, links) is Err(reason) {
    return Err(reason)
  }
  // Separate namespaces allow a bank and processor to reuse the same ID.
  // Consuming each ID exactly once catches duplicates, even across groups.
  let left : Map[String, Batch] = Map([])
  let right : Map[String, Credit] = Map([])
  for b in batches {
    left[b.id] = b
  }
  for c in credits {
    right[c.id] = c
  }
  for index, group in plan {
    let m = group.batches.length()
    let n = group.credits.length()
    if m == 0 || n == 0 || (m > 1 && n > 1) {
      return Err("group[\{index}]: expected a nonempty pair, split or merge")
    }
    if m > policy.max_parts || n > policy.max_parts {
      return Err("group[\{index}]: too many parts")
    }
    let sources = []
    let mut expected = 0L
    for i, id in group.batches {
      guard left.remove_and_get(id) is Some(b) else {
        return Err("group[\{index}].batches[\{i}]: unknown or reused ID")
      }
      sources.push(b)
      // Input validation bounds every operand and the sum. Compute the
      // net directly, without relying on the solver's intermediate rows.
      expected += b.gross - b.refund - b.fee
    }
    let mut received = 0L
    for j, id in group.credits {
      guard right.remove_and_get(id) is Some(c) else {
        return Err("group[\{index}].credits[\{j}]: unknown or reused ID")
      }
      received += c.amount
      // One side is a singleton, so checking every edge takes linear work.
      for b in sources {
        if b.account != c.account || b.currency != c.currency {
          return Err(
            "group[\{index}]: \{b.id} and \{c.id} differ in account or currency",
          )
        }
        let lag = c.day - b.day
        if lag < 0 || lag > policy.window {
          return Err(
            "group[\{index}]: \{b.id} to \{c.id} outside posting window",
          )
        }
      }
    }
    if expected != received || expected != group.amount {
      return Err(
        "group[\{index}]: net \{expected}, received \{received}, claimed \{group.amount}",
      )
    }
  }
  if !left.is_empty() || !right.is_empty() {
    return Err(
      "unassigned rows: batches=\{left.length()}, credits=\{right.length()}",
    )
  }
  for i, fact in links {
    let included = plan.any(g => {
      g.batches.contains(fact.batch) && g.credits.contains(fact.credit)
    })
    if included != fact.required {
      return Err("links[\{i}]: plan disagrees with evidence")
    }
  }
  Ok(())
}
