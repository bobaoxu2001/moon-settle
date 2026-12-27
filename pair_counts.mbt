///|
/// Exact numbers of complete one-to-one assignments. by_pair[i][j] counts
/// assignments containing input batch i and input credit j, in source order.
/// Counts are combinatorial, not probabilities. When total is zero no edge
/// can be called forced.
#derive(Debug, Eq, ToJson)
pub(all) struct PairCounts {
  total : Int64
  by_pair : Array[Array[Int64]]
}

///|
/// Count all bijections of at most 16 batches and 16 credits with max_parts=1.
/// This opt-in calculation covers the whole request. It validates the same
/// settings as reconcile but uses a separate, fixed size cap instead of fuel.
/// Runtime O(n * 2^n), memory O(2^n + n^2). Every count fits in 16!.
pub fn pair_counts(
  batches : Array[Batch],
  credits : Array[Credit],
  policy : Policy,
  links~ : Array[Link] = [],
) -> Result[PairCounts, String] {
  match pair_counts_checked(batches, credits, policy, links) {
    Ok(value) => Ok(value)
    Err((msg, _)) => Err(msg)
  }
}

///|
fn pair_counts_checked(
  batches : Array[Batch],
  credits : Array[Credit],
  policy : Policy,
  links : Array[Link],
) -> Result[PairCounts, (String, String)] {
  if validate_input(batches, credits, policy, links) is Err(failure) {
    return Err(failure)
  }
  let n = batches.length()
  let m = credits.length()
  if policy.max_parts != 1 || n > 16 || m > 16 {
    return Err(
      (
        "pair_counts requires max_parts=1 and at most 16 rows per side", "count_scope",
      ),
    )
  }
  let by_pair = Array::makei(n, _ => Array::make(m, 0L))
  if n != m {
    return Ok({ total: 0L, by_pair, })
  }
  let choices : Array[Array[Int32]] = Array::makei(n, _ => [])
  for i, b in batches {
    for j, c in credits {
      let lag = c.day - b.day
      if b.account != c.account ||
        b.currency != c.currency ||
        lag < 0 ||
        lag > policy.window ||
        b.gross - b.refund - b.fee != c.amount {
        continue
      }
      // A required edge prevents reuse of either endpoint by another edge.
      if links.all(f => {
          let left = f.batch == b.id
          let right = f.credit == c.id
          if f.required {
            left == right
          } else {
            !(left && right)
          }
        }) {
        choices[i].push(j)
      }
    }
  }
  // Each mask consumes its popcount in consecutive batches. Every transition
  // sets one credit bit, so numeric mask order is already topological.
  let full = (1 << n) - 1
  let prefix = Array::make(full + 1, 0L)
  let suffix = Array::make(full + 1, 0L)
  prefix[0] = 1L
  for mask in 0..<full {
    if prefix[mask] == 0L {
      continue
    }
    for j in choices[mask.popcnt()] {
      let bit = 1 << j
      if (mask & bit) == 0 {
        prefix[mask | bit] += prefix[mask]
      }
    }
  }
  suffix[full] = 1L
  for offset in 1..<=full {
    let mask = full - offset
    if prefix[mask] == 0L {
      continue
    }
    let i = mask.popcnt()
    for j in choices[i] {
      let bit = 1 << j
      if (mask & bit) == 0 {
        let ways = suffix[mask | bit]
        suffix[mask] += ways
        // Every full matching using i -> j has one such prefix and suffix.
        by_pair[i][j] += prefix[mask] * ways
      }
    }
  }
  Ok({ total: prefix[full], by_pair, })
}

///|
/// Strict input as for reconcile_json. Returns decimal-string counts or an
/// error. Does not reinterpret split or merge requests as one-to-one.
pub fn pair_counts_json(raw : String) -> String {
  match decode_request(raw, false) {
    Err((msg, code)) => reject(msg, code)
    Ok((q, links)) =>
      match pair_counts_checked(q.batches, q.credits, q.policy(), links) {
        Err((msg, code)) => reject(msg, code)
        Ok(counts) => @json.to_json(counts).stringify()
      }
  }
}
