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
