///|
/// If twice the smallest amount exceeds the largest, no singleton
/// can ever match two or more parts. The reduction is sufficient only:
/// other buckets still use the general solver.
fn pairs_only(rows : Array[Row], policy : Policy) -> Bool {
  if policy.max_parts == 1 {
    return true
  }
  let mut lo = rows[0].amount
  let mut hi = lo
  for row in rows {
    lo = lo.min(row.amount)
    hi = hi.max(row.amount)
  }
  lo * 2L > hi
}

///|
/// For equal amounts, allowed posting intervals slide monotonically as
/// batch days increase. Uncrossing any inversion preserves feasibility.
/// A different perfect assignment crosses some cut k: an earlier batch
/// takes a credit after k, and a later batch takes one at or before k.
/// Thus the adjacent pair at that cut can be swapped in the sorted plan.
/// This decides uniqueness without materializing a dense bipartite graph.
fn ordered_pairs(
  rows : Array[Row],
  split : Int32,
  policy : Policy,
  fuel : Fuel,
  audit : Audit,
) -> (Status, Array[Array[Group]], Diagnosis)? {
  if split * 2 != rows.length() || !pairs_only(rows, policy) {
    return None
  }
  let l = Array::makei(split, i => i)
  let r = Array::makei(split, i => i + split)
  l.sort_by_key(i => (rows[i].amount, rows[i].day, i))
  r.sort_by_key(i => (rows[i].amount, rows[i].day, i))
  // A sorted mismatch is a proof. If amounts first diverge at i, the
  // smaller amount occurs more often on its own side. A date violation
  // means uncrossing cannot produce a valid assignment for this amount.
  for i in 0..<split {
    if !fuel.take() {
      return Some((Limit, [], reason("budget")))
    }
    let b = rows[l[i]]
    let c = rows[r[i]]
    if b.amount != c.amount || c.day < b.day || c.day - b.day > policy.window {
      let amount = b.amount.min(c.amount)
      let ids = []
      for index, row in rows {
        if row.amount == amount {
          ids.push(index)
        }
      }
      let issue = affected("conflict", rows, split, ids)
      let code = if issue.batches.is_empty() || issue.credits.is_empty() {
        "amount"
      } else {
        "conflict"
      }
      return Some((Impossible, [], { ..issue, code, }))
    }
  }
  let mut swap = None
  let plan = []
  for i in 0..<split {
    if !fuel.take() {
      return Some((Limit, [], reason("budget")))
    }
    plan.push(explain(rows, split, [l[i], r[i]]))
    audit.marks.push("forced")
    if i > 0 && rows[l[i - 1]].amount == rows[l[i]].amount {
      if swap is None && !fuel.take() {
        return Some((Limit, [], reason("budget")))
      }
      if rows[r[i - 1]].day >= rows[l[i]].day &&
        rows[r[i]].day - rows[l[i - 1]].day <= policy.window {
        audit.marks[i - 1] = "variable"
        audit.marks[i] = "variable"
        if swap is None || l[i - 1] == audit.focus || l[i] == audit.focus {
          swap = Some(i)
        }
      }
    }
  }
  guard swap is Some(k) else { return Some((Unique, [plan], reason("unique"))) }
  let other = plan.copy()
  other[k - 1] = explain(rows, split, [l[k - 1], r[k]])
  other[k] = explain(rows, split, [l[k], r[k - 1]])
  let issue = affected("ambiguous", rows, split, [
    l[k - 1],
    l[k],
    r[k - 1],
    r[k],
  ])
  Some((Ambiguous, [plan, other], issue))
}
