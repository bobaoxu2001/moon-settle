///|
/// Window is the maximum posting lag, in caller-defined whole days.
/// Max parts applies to the larger side of a group. Budget is per bucket.
#derive(Debug, Eq, ToJson)
pub(all) struct Policy {
  window : Int32
  max_parts : Int32
  budget : Int32
}

///|
fn valid_key(value : String) -> Bool {
  !value.is_empty() &&
  value.length() <= 128 &&
  value.trim_by(Char::is_whitespace).length() == value.length() &&
  value
  .iter()
  .all(c => {
    c == ' ' ||
    (
      !c.is_whitespace() &&
      c > ' ' &&
      (c < '\u007f' || c > '\u009f') &&
      c != '\u00ad' &&
      c != '\u061c' &&
      c != '\ufeff' &&
      (c < '\u200b' || c > '\u200f') &&
      (c < '\u202a' || c > '\u202e') &&
      (c < '\u2060' || c > '\u206f')
    )
  })
}

///|
fn check_row(
  seen : Map[String, Bool],
  id : String,
  account : String,
  currency : String,
  day : Int32,
) -> String? {
  if !valid_key(id) || !valid_key(account) {
    return Some("invalid id or account")
  }
  if seen.contains(id) {
    return Some("duplicate id: \{id}")
  }
  if currency.length() != 3 || !currency.iter().all(c => c >= 'A' && c <= 'Z') {
    return Some("\{id}: currency must be three uppercase ASCII letters")
  }
  if day < 0 || day > 1_000_000 {
    return Some("\{id}: day out of range")
  }
  seen[id] = true
  None
}

///|
/// Validate search settings independently of any input rows.
pub fn Policy::validate(self : Policy) -> Result[Unit, String] {
  if self.window < 0 ||
    self.window > 365 ||
    self.max_parts < 1 ||
    self.max_parts > 6 ||
    self.budget < 1 ||
    self.budget > 200_000 {
    return Err("expected window 0..365, max_parts 1..6, budget 1..200000")
  }
  Ok(())
}

///|
/// Check the whole request atomically before generating any candidates.
pub fn validate(
  batches : Array[Batch],
  credits : Array[Credit],
  policy : Policy,
) -> Result[Unit, String] {
  if policy.validate() is Err(msg) {
    return Err(msg)
  }
  validate_rows(batches, credits)
}

///|
/// One ordered boundary shared by typed calls, JSON imports and plan checks.
/// Return the stage with its diagnostic so adapters never rerun validation.
fn validate_input(
  batches : Array[Batch],
  credits : Array[Credit],
  policy : Policy,
  links : Array[Link],
) -> Result[Unit, (String, String)] {
  if policy.validate() is Err(msg) {
    return Err((msg, "invalid_policy"))
  }
  if validate_rows(batches, credits) is Err(msg) {
    return Err((msg, "invalid_rows"))
  }
  if check_links(batches, credits, links) is Err(msg) {
    return Err((msg, "invalid_links"))
  }
  Ok(())
}

///|
fn validate_rows(
  batches : Array[Batch],
  credits : Array[Credit],
) -> Result[Unit, String] {
  if batches.length() > 256 ||
    batches.length() + credits.length() > 256 ||
    (batches.is_empty() && credits.is_empty()) {
    return Err("expected 1..256 total rows")
  }
  let left = Map([])
  for b in batches {
    if check_row(left, b.id, b.account, b.currency, b.day) is Some(msg) {
      return Err("batch: \{msg}")
    }
    if b.net() is Err(msg) {
      return Err(msg)
    }
  }
  let right = Map([])
  for c in credits {
    if check_row(right, c.id, c.account, c.currency, c.day) is Some(msg) {
      return Err("credit: \{msg}")
    }
    if c.amount <= 0L || c.amount > MaxMinor {
      return Err("credit \{c.id}: amount out of range")
    }
  }
  Ok(())
}
