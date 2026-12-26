///|
#cfg(target="js")
const Node = true

///|
#cfg(not(target="js"))
const Node = false

///|
/// Pass one JSON document or run the synthetic deposit example.
/// Do not put confidential data in command-line arguments.
fn main {
  let args = @env.args()
  if Node && !args.is_empty() {
    ignore(args.remove(0))
  }
  let demo =
    #|{"window":3,"max_parts":2,"budget":50000,
    #| "batches":[
    #|   {"id":"S1","account":"shop","currency":"CNY","day":1,"gross":"10000","refund":"100","fee":"150"},
    #|   {"id":"S2","account":"shop","currency":"CNY","day":2,"gross":"5500","refund":"200","fee":"50"}],
    #| "credits":[{"id":"C1","account":"shop","currency":"CNY","day":3,"amount":"15000"}]}
  let request = match args {
    [_] | [] => demo
    [_, raw] => raw
    _ => {
      println("usage: moon run cmd/demo [-- '<JSON>']")
      @env.exit(2)
    }
  }
  let response = @settle.reconcile_json(request)
  println(response)
  if response.has_prefix("{\"error\":") {
    @env.exit(1)
  }
}
