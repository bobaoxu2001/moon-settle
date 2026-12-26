///|
/// Encode large monetary amounts as strings on every backend.
pub impl ToJson for Report with fn to_json(self) {
  let status = match self.status {
    Unique => "unique"
    Ambiguous => "ambiguous"
    Impossible => "impossible"
    Limit => "limit"
  }
  {
    "account": @json.to_json(self.account),
    "currency": @json.to_json(self.currency),
    "expected": @json.to_json(self.expected),
    "received": @json.to_json(self.received),
    "delta": @json.to_json(self.delta),
    "steps": @json.to_json(self.steps),
    "status": @json.to_json(status),
    "diagnosis": @json.to_json(self.diagnosis),
    "plans": @json.to_json(self.plans),
  }
}

///|
#derive(@json.FromJson)
priv struct Request {
  batches : Array[Batch]
  credits : Array[Credit]
  window : Int32
  max_parts : Int32
  budget : Int32
}

///|
fn digits(s : String) -> Bool {
  !s.is_empty() && s.iter().all(c => c >= '0' && c <= '9')
}

///|
/// Verify the lexical form before decoding. A number such as
/// 1.00000000000000001 could otherwise round to 1 during parsing.
fn whole_number(v : Json?) -> Bool {
  match v {
    Some(Number(_, repr=Some(raw))) => digits(raw)
    _ => false
  }
}

///|
fn check_shape(value : Json) -> String? {
  guard value is Object(obj) && obj.length() == 5 else {
    return Some("expected batches, credits, window, max_parts and budget")
  }
  for key in ["window", "max_parts", "budget"] {
    if !whole_number(obj.get(key)) {
      return Some("\{key}: expected unsigned integer")
    }
  }
  for side in ["batches", "credits"] {
    guard obj.get(side) is Some(Array(rows)) && rows.length() <= 256 else {
      return Some("\{side}: expected an array of at most 256 rows")
    }
    let money = if side == "batches" {
      ["gross", "refund", "fee"]
    } else {
      ["amount"]
    }
    for i, row in rows {
      guard row is Object(fields) && fields.length() == money.length() + 4 else {
        return Some("\{side}[\{i}]: unexpected or missing fields")
      }
      if !whole_number(fields.get("day")) {
        return Some("\{side}[\{i}].day: expected unsigned integer")
      }
      for name in money {
        guard fields.get(name) is Some(String(raw)) &&
          raw.length() <= 16 &&
          digits(raw) &&
          (raw == "0" || !raw.has_prefix("0")) else {
          return Some(
            "\{side}[\{i}].\{name}: expected canonical decimal string of 1..16 digits",
          )
        }
      }
    }
  }
  None
}

///|
/// Strict JSON boundary for external tools. Return either {"reports":[...]}
/// or {"error":"..."}. Reject duplicate keys and unknown fields.
pub fn reconcile_json(raw : String) -> String {
  fn reject(msg : String) -> String {
    let obj : Json = { "error": @json.to_json(msg) }
    obj.stringify()
  }
  if raw.length() > 524288 {
    return reject("request too large")
  }
  let parsed = @json.parse(
    raw[:],
    reject_duplicate_keys=true,
    preserve_number_repr=true,
  ) catch {
    _ => return reject("invalid JSON, duplicate key or excessive nesting")
  }
  if check_shape(parsed) is Some(msg) {
    return reject(msg)
  }
  let input : Request = @json.from_json(parsed) catch {
    _ => return reject("invalid field type, name or integer range")
  }
  let p : Policy = {
    window: input.window,
    max_parts: input.max_parts,
    budget: input.budget,
  }
  match reconcile(input.batches, input.credits, p) {
    Err(msg) => reject(msg)
    Ok(reports) => {
      let obj : Json = { "reports": @json.to_json(reports) }
      obj.stringify()
    }
  }
}
