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
    "audit_steps": @json.to_json(self.audit_steps),
    "stability": @json.to_json(self.stability),
    "status": @json.to_json(status),
    "diagnosis": @json.to_json(self.diagnosis),
    "plans": @json.to_json(self.plans),
  }
}

///|
#derive(@json.FromJson, ToJson)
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
fn reject(msg : String, code : String) -> String {
  let obj : Json = { "error": @json.to_json(msg), "code": @json.to_json(code) }
  obj.stringify()
}

///|
fn decode_request(
  raw : String,
  allow_bundle : Bool,
) -> Result[(Request, Array[Link]), (String, String)] {
  if raw.length() > (if allow_bundle { 2097152 } else { 524288 }) {
    return Err(("request too large", "too_large"))
  }
  let doc = @json.parse(
    raw[:],
    reject_duplicate_keys=true,
    preserve_number_repr=true,
  ) catch {
    _ =>
      return Err(
        ("invalid JSON, duplicate key or excessive nesting", "invalid_json"),
      )
  }
  let parsed = if allow_bundle &&
    doc is Object(fields) &&
    fields.length() == 2 &&
    fields.get("input") is Some(original) &&
    fields.get("output") is Some(Object(_)) {
    original
  } else {
    if raw.length() > 524288 {
      return Err(("request too large", "too_large"))
    }
    doc
  }
  guard parsed is Object(obj) else {
    return Err(("expected a request object", "invalid_shape"))
  }
  let links : Array[Link] = []
  if obj.remove_and_get("links") is Some(value) {
    guard value is Array(items) && items.length() <= 256 else {
      return Err(("links: expected at most 256 entries", "invalid_links"))
    }
    for i, item in items {
      guard item is Object(fields) &&
        fields.length() == 3 &&
        fields.get("batch") is Some(String(b)) &&
        fields.get("credit") is Some(String(c)) &&
        fields.get("required") is Some(True | False) else {
        return Err(
          ("links[\{i}]: expected batch, credit and required", "invalid_links"),
        )
      }
      links.push({
        batch: b,
        credit: c,
        required: fields.get("required") is Some(True),
      })
    }
  }
  if check_shape(parsed) is Some(msg) {
    return Err((msg, "invalid_shape"))
  }
  let input : Request = @json.from_json(parsed) catch {
    _ =>
      return Err(("invalid field type, name or integer range", "invalid_shape"))
  }
  Ok((input, links))
}

///|
fn Request::policy(self : Request) -> Policy {
  { window: self.window, max_parts: self.max_parts, budget: self.budget, }
}

///|
// Classify failures by the stage that rejected them. Never parse a row ID
// or the human-readable message to decide which machine code to return.
// Recheck only on failure, preserving the fast path and the typed API.
fn Request::failure_code(
  self : Request,
  links : Array[Link],
  fallback : String,
) -> String {
  let policy = self.policy()
  if policy.validate() is Err(_) {
    return "invalid_policy"
  }
  if validate(self.batches, self.credits, policy) is Err(_) {
    return "invalid_rows"
  }
  if check_links(self.batches, self.credits, links) is Err(_) {
    return "invalid_links"
  }
  fallback
}

///|
/// Import either a raw request or a saved {input,output} bundle. Never
/// trust saved results. Validate the original input before returning it
/// in canonical form, with money encoded as decimal strings.
pub fn read_request(raw : String) -> String {
  match decode_request(raw, true) {
    Err((msg, code)) => reject(msg, code)
    Ok((q, links)) =>
      match validate(q.batches, q.credits, q.policy()) {
        Err(msg) =>
          reject(
            msg,
            if q.policy().validate() is Err(_) {
              "invalid_policy"
            } else {
              "invalid_rows"
            },
          )
        Ok(_) => {
          if check_links(q.batches, q.credits, links) is Err(msg) {
            return reject(msg, "invalid_links")
          }
          let doc = @json.to_json(q)
          if !links.is_empty() && doc is Object(obj) {
            obj["links"] = @json.to_json(links)
          }
          doc.stringify()
        }
      }
  }
}

///|
/// Strict JSON boundary for external tools. Return either {"reports":[...]}
/// or {"error":"...", "code":"..."}. Reject duplicate keys and unknown fields.
pub fn reconcile_json(raw : String, focus~ : String = "") -> String {
  match decode_request(raw, false) {
    Err((msg, code)) => reject(msg, code)
    Ok((q, links)) =>
      match reconcile(q.batches, q.credits, q.policy(), links~, focus~) {
        Err(msg) => reject(msg, q.failure_code(links, "invalid_focus"))
        Ok(reports) => {
          let obj : Json = { "reports": @json.to_json(reports) }
          obj.stringify()
        }
      }
  }
}
