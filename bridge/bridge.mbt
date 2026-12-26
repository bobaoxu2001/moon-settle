///|
/// Bridge for the offline demo. The browser executes the same solver as the CLI.
#export_name("settle")
pub fn settle(raw : String) -> String {
  @engine.reconcile_json(raw)
}
