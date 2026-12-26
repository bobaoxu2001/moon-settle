///|
/// One processor settlement. All monetary fields are integer minor units.
#derive(Debug, Eq, ToJson, @json.FromJson)
pub(all) struct Batch {
  id : String
  account : String
  currency : String
  day : Int32
  gross : Int64
  refund : Int64
  fee : Int64
}

///|
/// A posted, positive bank credit. IDs live in a separate namespace.
#derive(Debug, Eq, ToJson, @json.FromJson)
pub(all) struct Credit {
  id : String
  account : String
  currency : String
  day : Int32
  amount : Int64
}

///|
/// Bound each operand before subtraction. Even a whole file of 256 rows
/// fits into a signed Int64 total under this cap.
const MaxMinor : Int64 = 9_000_000_000_000_000L

///|
/// Check gross, refund and fee before computing a positive net payout.
pub fn Batch::net(self : Batch) -> Result[Int64, String] {
  for part in [self.gross, self.refund, self.fee] {
    if part < 0L || part > MaxMinor {
      return Err("batch \{self.id}: monetary field out of range")
    }
  }
  let net = self.gross - self.refund - self.fee
  if net <= 0L {
    return Err("batch \{self.id}: non-positive net")
  }
  Ok(net)
}
