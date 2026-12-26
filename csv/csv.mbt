///|
#derive(Eq)
priv enum State {
  Start
  Bare
  Quoted
  Closed
}

///|
/// A physical line always corresponds to one record. The Closed state
/// distinguishes doubled quotes from text after a closing quote.
fn record(line : StringView, width : Int32) -> Result[Array[String], String] {
  let fields = []
  let field = StringBuilder()
  let mut state = Start
  for ch in line {
    if ch == '\r' || ch == '\n' || ch == '\u2028' || ch == '\u2029' {
      return Err("unsupported line break")
    }
    if ch == ',' && state != Quoted {
      if fields.length() >= width - 1 {
        return Err("too many columns")
      }
      fields.push(field.to_string())
      field.reset()
      state = Start
    } else if ch == '"' {
      match state {
        Start => state = Quoted
        Quoted => state = Closed
        Closed => {
          field.write_char(ch)
          state = Quoted
        }
        Bare => return Err("quote inside unquoted field")
      }
    } else {
      if state == Closed {
        return Err("text after closing quote")
      }
      field.write_char(ch)
      if state == Start {
        state = Bare
      }
    }
  }
  if state == Quoted {
    return Err("unclosed quote or multiline field")
  }
  fields.push(field.to_string())
  if fields.length() != width {
    return Err("missing columns")
  }
  Ok(fields)
}

///|
fn table(
  raw : String,
  header : Array[String],
  limit : Int32,
) -> Result[Array[Json], String] {
  let mut rest = if raw.has_prefix("\ufeff") { raw[1:] } else { raw[:] }
  let rows = []
  let mut number = 0
  while !rest.is_empty() {
    number += 1
    if number > limit + 1 {
      return Err("line \{number}: more than 256 rows across both files")
    }
    let line = match rest.split_once("\n") {
      Some((line, tail)) => {
        rest = tail
        if line.has_suffix("\r") {
          line[:line.length() - 1]
        } else {
          line
        }
      }
      None => {
        let line = rest
        rest = ""
        line
      }
    }
    let fields = match record(line, header.length()) {
      Ok(fields) => fields
      Err(msg) => return Err("line \{number}: \{msg}")
    }
    if number == 1 {
      if fields != header {
        return Err("line 1: expected \{header.join(",")}")
      }
      continue
    }
    let data : Map[String, Json] = Map([])
    for i, key in header {
      let s = fields[i]
      if s.is_empty() || s.length() > 128 {
        return Err("line \{number}: invalid \{key} length")
      }
      if key == "day" {
        let mut day = 0L
        for c in s {
          if c < '0' || c > '9' {
            return Err("line \{number}: day must be an unsigned integer")
          }
          day = day * 10L + (c.to_int() - 48).to_int64()
          if day > 2147483647L {
            return Err("line \{number}: day overflow")
          }
        }
        data[key] = @json.to_json(day.to_int())
      } else {
        data[key] = @json.to_json(s)
      }
    }
    rows.push(@json.to_json(data))
  }
  if number == 0 {
    return Err("line 1: missing header")
  }
  Ok(rows)
}

///|
fn error(msg : String, code~ : String = "invalid_csv") -> String {
  let result : Json = {
    "error": @json.to_json(msg),
    "code": @json.to_json(code),
  }
  result.stringify()
}

///|
/// Import two decoded UTF-8 files with fixed headers. Accept an optional
/// leading BOM, LF or CRLF, quoted commas and doubled quotes. Multiline
/// records are unsupported. One side may contain only its header.
/// Returns the same canonical request JSON or error object as read_request.
pub fn read_csv(
  batches_csv : String,
  credits_csv : String,
  policy : @settle.Policy,
) -> String {
  if policy.validate() is Err(msg) {
    return error("policy: " + msg, code="invalid_policy")
  }
  if batches_csv.length() > 524288 {
    return error("batches: file too large", code="too_large")
  }
  if credits_csv.length() > 524288 {
    return error("credits: file too large", code="too_large")
  }
  let left = match
    table(
      batches_csv,
      ["id", "account", "currency", "day", "gross", "refund", "fee"],
      256,
    ) {
    Err(msg) => return error("batches: \{msg}")
    Ok(rows) => rows
  }
  let right = match
    table(
      credits_csv,
      ["id", "account", "currency", "day", "amount"],
      256 - left.length(),
    ) {
    Err(msg) => return error("credits: \{msg}")
    Ok(rows) => rows
  }
  fn canonical(n : Int32) -> String {
    let l = if n < left.length() { n } else { left.length() }
    let request : Json = {
      "batches": @json.to_json(left[:l]),
      "credits": @json.to_json(right[:n - l]),
      "window": @json.to_json(policy.window),
      "max_parts": @json.to_json(policy.max_parts),
      "budget": @json.to_json(policy.budget),
    }
    @settle.read_request(request.stringify())
  }
  let count = left.length() + right.length()
  let output = canonical(count)
  if !output.has_prefix("{\"error\":") {
    return output
  }
  if count == 0 {
    return error("batches and credits: no data rows")
  }
  // Validation is prefix-monotone for nonempty inputs. Locate the first
  // rejected record on failure only. Never replicate the core money rules.
  let mut lo = 1
  let mut hi = count
  while lo < hi {
    let mid = (lo + hi) / 2
    if canonical(mid).has_prefix("{\"error\":") {
      hi = mid
    } else {
      lo = mid + 1
    }
  }
  let location = if lo <= left.length() {
    "batches: line \{lo+1}"
  } else {
    "credits: line \{lo-left.length()+1}"
  }
  let detail = @json.parse(canonical(lo)[:]) catch { _ => return output }
  guard detail is { "error": String(msg), .. } else { return output }
  error("\{location}: \{msg}")
}
