///|
/// Bridge for the offline demo. The browser executes the same solver as the CLI.
#export_name("settle")
pub fn settle(raw : String) -> String {
  @engine.reconcile_json(raw)
}

///|
/// Validate imported files before converting to browser-native values.
#export_name("readRequest")
pub fn read_request(raw : String) -> String {
  @engine.read_request(raw)
}

///|
/// Decode the two input tables with the same policy as the interactive lab.
#export_name("readCsv")
pub fn read_csv(
  batches : String,
  credits : String,
  window : Int32,
  max_parts : Int32,
  budget : Int32,
) -> String {
  @csv.read_csv(batches, credits, { window, max_parts, budget, })
}

///|
/// Request a counterexample specifically changing one variable group.
#export_name("illustrate")
pub fn illustrate(raw : String, batch : String) -> String {
  @engine.reconcile_json(raw, focus=batch)
}

///|
/// Count all eligible assignments for a small one-to-one ledger.
#export_name("pairCounts")
pub fn pair_counts(raw : String) -> String {
  @engine.pair_counts_json(raw)
}
