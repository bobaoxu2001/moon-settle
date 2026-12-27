///|
/// Number of complete assignments that would survive either answer to
/// "Does this batch correspond to this credit?" Both counts are positive.
#derive(Debug, Eq, ToJson)
pub(all) struct ReviewChoice {
  batch : String
  credit : String
  confirmed : Int64
  excluded : Int64
}

///|
/// The matrix follows source order. Choices use IDs and have a stable order
/// even if the input rows are permuted. No choice is itself a receipt.
#derive(Debug, Eq, ToJson)
pub(all) struct ReviewOptions {
  counts : PairCounts
  choices : Array[ReviewChoice]
}

///|
/// Rank unresolved pairs by the worst-case number of assignments remaining
/// after checking one receipt. Ties break by batch ID, then credit ID,
/// using MoonBit string order (UTF-16 length, then code units).
/// This minimizes one review step only, assuming either answer is available.
/// It does not predict which answer is more likely or add any evidence.
///
/// As with pair_counts, the entire request must use max_parts=1 with at most
/// 16 rows per side. If no choices remain, distinguish an impossible ledger
/// from a unique one by inspecting counts.total (zero or one).
pub fn review_pairs(
  batches : Array[Batch],
  credits : Array[Credit],
  policy : Policy,
  links~ : Array[Link] = [],
) -> Result[ReviewOptions, String] {
  match review_pairs_checked(batches, credits, policy, links) {
    Ok(value) => Ok(value)
    Err((msg, _)) => Err(msg)
  }
}

///|
fn review_pairs_checked(
  batches : Array[Batch],
  credits : Array[Credit],
  policy : Policy,
  links : Array[Link],
) -> Result[ReviewOptions, (String, String)] {
  let counts = match pair_counts_checked(batches, credits, policy, links) {
    Ok(value) => value
    Err(failure) => return Err(failure)
  }
  let choices : Array[ReviewChoice] = []
  for i, row in counts.by_pair {
    for j, confirmed in row {
      // Every assignment contains the edge or omits it. The two outcomes
      // partition the current assignments, so no second solve is needed.
      if confirmed > 0L && confirmed < counts.total {
        choices.push({
          batch: batches[i].id,
          credit: credits[j].id,
          confirmed,
          excluded: counts.total - confirmed,
        })
      }
    }
  }
  choices.sort_by_key(c => (c.confirmed.max(c.excluded), c.batch, c.credit))
  Ok({ counts, choices, })
}

///|
/// Use the same strict input and error codes as pair_counts_json.
/// The result contains counts and choices, with decimal-string counts.
pub fn review_pairs_json(raw : String) -> String {
  match decode_request(raw, false) {
    Err((msg, code)) => reject(msg, code)
    Ok((q, links)) =>
      match review_pairs_checked(q.batches, q.credits, q.policy(), links) {
        Err((msg, code)) => reject(msg, code)
        Ok(options) => @json.to_json(options).stringify()
      }
  }
}
