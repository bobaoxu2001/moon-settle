///|
/// An externally supplied fact about one batch-credit edge. A required
/// edge may still participate in a larger split or merge.
#derive(Eq, Debug, @json.FromJson, ToJson)
pub(all) struct Link {
  batch : String
  credit : String
  required : Bool
}

///|
/// Validate names after the source rows have passed validate(). A pair
/// identifies one fact. Duplicates, including contradictions, are errors.
fn check_links(
  batches : Array[Batch],
  credits : Array[Credit],
  facts : Array[Link],
) -> Result[Unit, String] {
  if facts.is_empty() {
    return Ok(())
  }
  if facts.length() > 256 {
    return Err("links: expected at most 256 entries")
  }
  let left : Map[String, Batch] = Map([])
  let right : Map[String, Credit] = Map([])
  for row in batches {
    left[row.id] = row
  }
  for row in credits {
    right[row.id] = row
  }
  let seen : Map[(String, String), Bool] = Map([])
  for i, fact in facts {
    guard left.get(fact.batch) is Some(b) else {
      return Err("links[\{i}]: unknown batch ID")
    }
    guard right.get(fact.credit) is Some(c) else {
      return Err("links[\{i}]: unknown credit ID")
    }
    if b.account != c.account || b.currency != c.currency {
      return Err("links[\{i}]: different accounts or currencies")
    }
    let pair = (b.id, c.id)
    if seen.contains(pair) {
      return Err("links[\{i}]: duplicate batch-credit pair")
    }
    seen[pair] = true
  }
  Ok(())
}

///|
/// In a legal star every cross-side pair of members is an edge. A
/// required pair must appear together or not at all in each candidate.
/// Index required neighbors and forbidden edges before filtering.
priv struct Rules {
  must : Array[Array[Int32]]
  excluded : Array[Array[Bool]]
}

///|
fn index_rules(rows : Array[Row], split : Int32, facts : Array[Link]) -> Rules {
  let left : Map[String, Int32] = Map([])
  let right : Map[String, Int32] = Map([])
  for i, row in rows {
    if i < split {
      left[row.id] = i
    } else {
      right[row.id] = i
    }
  }
  let n = rows.length()
  let rules : Rules = {
    must: Array::makei(n, _ => []),
    excluded: Array::makei(n, _ => Array::make(n, false)),
  }
  for fact in facts {
    let a = left[fact.batch]
    let b = right[fact.credit]
    if fact.required {
      rules.must[a].push(b)
      rules.must[b].push(a)
    } else {
      rules.excluded[a][b] = true
      rules.excluded[b][a] = true
    }
  }
  rules
}

///|
fn Rules::allows(self : Rules, group : Array[Int32]) -> Bool {
  for v in group {
    if self.must[v].length() >= group.length() ||
      self.must[v].any(w => !group.contains(w)) ||
      self.excluded[group[0]][v] {
      return false
    }
  }
  true
}

///|
/// Per-group decisions refer to the first complete plan. Auxiliary
/// searches draw only on the fuel left by the main classification.
priv struct Audit {
  focus : Int32
  marks : Array[String]
  mut spent : Int32
}
