///|
/// A lot uses one center. Each center needs exactly capacity[center]
/// lots. The arrays use the same global row indexes as exact cover.
priv struct Allocation {
  eligible : Array[Array[Int32]]
  capacity : Array[Int32]
  owner : Array[Int32]
  filled : Array[Array[Int32]]
}

///|
/// Augment along a shortest alternating path. A full center may release
/// one of its lots if that lot can be reassigned. Change the assignment
/// only after reaching spare capacity. None means fuel was exhausted.
fn Allocation::augment(self : Allocation, source : Int32, fuel : Fuel) -> Bool? {
  let parent = Array::make(self.owner.length(), -1)
  let queue = [source]
  let mut cursor = 0
  while cursor < queue.length() {
    let lot = queue[cursor]
    cursor += 1
    for target in self.eligible[lot] {
      if !fuel.take() {
        return None
      }
      if parent[target] >= 0 {
        continue
      }
      parent[target] = lot
      if self.filled[target].length() == self.capacity[target] {
        queue.append(self.filled[target][:])
        continue
      }
      let mut center = target
      while center >= 0 {
        let item = parent[center]
        let old = self.owner[item]
        self.owner[item] = center
        self.filled[center].push(item)
        if old >= 0 {
          let held = self.filled[old]
          for i, value in held {
            if value == item {
              ignore(held.remove(i))
              break
            }
          }
        }
        center = old
      }
      return Some(true)
    }
  }
  Some(false)
}

///|
/// Label strongly connected components of the exchange graph. An owned
/// edge points from center to lot, any other eligible edge from lot to
/// center. Every nontrivial SCC consists of vertices on directed cycles.
fn exchange_classes(
  graph : Array[Array[Int32]],
) -> (Array[Int32], Array[Int32]) {
  let n = graph.length()
  let reverse : Array[Array[Int32]] = Array::makei(n, _ => [])
  for i, edges in graph {
    for j in edges {
      reverse[j].push(i)
    }
  }
  let seen = Array::make(n, false)
  let order = []
  fn visit(v : Int32) -> Unit {
    if seen[v] {
      return
    }
    seen[v] = true
    for w in graph[v] {
      visit(w)
    }
    order.push(v)
  }
  for i in 0..<n {
    visit(i)
  }
  let label = Array::make(n, -1)
  let size = Array::make(n, 0)
  fn assign(v : Int32, root : Int32) -> Unit {
    if label[v] >= 0 {
      return
    }
    label[v] = root
    size[root] += 1
    for w in reverse[v] {
      assign(w, root)
    }
  }
  for i in 0..<n {
    let v = order[n - 1 - i]
    assign(v, v)
  }
  (label, size)
}

///|
/// Search inside the SCC for a shortest exchange cycle through start.
/// The cycle must include this exact center to witness its variability.
/// A nontrivial SCC always contains such a return path.
fn exchange_cycle(
  graph : Array[Array[Int32]],
  label : Array[Int32],
  start : Int32,
) -> Array[Int32] {
  let via = Array::make(graph.length(), -1)
  let queue = [start]
  let mut cursor = 0
  while via[start] < 0 && cursor < queue.length() {
    let v = queue[cursor]
    cursor += 1
    for next in graph[v] {
      if label[next] == label[start] && via[next] < 0 {
        via[next] = v
        queue.push(next)
      }
    }
  }
  let path = [start]
  let mut v = via[start]
  while v != start {
    path.push(v)
    v = via[v]
  }
  path.rev_in_place()
  path
}

///|
/// Arbitrary link exclusions destroy the sorted-interval property. When
/// the direction is forced, solve a capacitated bipartite assignment
/// without expanding equivalent slots or enumerating candidate stars.
fn constrained_assignment(
  rows : Array[Row],
  split : Int32,
  left : Array[Int32],
  right : Array[Int32],
  policy : Policy,
  fuel : Fuel,
  rules : Rules,
  audit : Audit,
) -> (Status, Array[Array[Group]], Diagnosis)? {
  let pair = left.length() == right.length()
  if pair && !pairs_only(rows, policy) {
    return None
  }
  let merge = left.length() > right.length()
  let (lots, centers) = if merge { (left, right) } else { (right, left) }
  let unit = rows[lots[0]].amount
  if !pair &&
    (
      lots.any(i => rows[i].amount != unit) ||
      centers.any(i => rows[i].amount < unit)
    ) {
    return None
  }
  let n = rows.length()
  let assignment : Allocation = {
    eligible: Array::makei(n, _ => []),
    capacity: Array::make(n, 1),
    owner: Array::make(n, -1),
    filled: Array::makei(n, _ => []),
  }
  if !pair {
    for v in centers {
      let value = rows[v].amount
      if value % unit != 0L || value / unit > policy.max_parts.to_int64() {
        return Some((Impossible, [], affected("amount", rows, split, [v])))
      }
      assignment.capacity[v] = (value / unit).to_int()
    }
  }
  // A required edge fixes its lot, even if a center has several lots.
  for u in lots {
    let must = rules.must[u]
    for v in centers {
      if !fuel.take() {
        return Some((Limit, [], reason("budget")))
      }
      if (pair && rows[u].amount != rows[v].amount) ||
        rules.excluded[u][v] ||
        (!must.is_empty() && (must.length() > 1 || must[0] != v)) {
        continue
      }
      let lag = if merge {
        rows[v].day - rows[u].day
      } else {
        rows[u].day - rows[v].day
      }
      if lag >= 0 && lag <= policy.window {
        assignment.eligible[u].push(v)
      }
    }
    if assignment.eligible[u].is_empty() {
      return Some((Impossible, [], affected("evidence", rows, split, [u])))
    }
  }
  let order = lots.copy()
  order.sort_by_key(i => (assignment.eligible[i].length(), i))
  for u in order {
    match assignment.augment(u, fuel) {
      None => return Some((Limit, [], reason("budget")))
      Some(false) =>
        return Some((Impossible, [], affected("evidence", rows, split, [u])))
      Some(true) => ()
    }
  }
  let graph : Array[Array[Int32]] = Array::makei(n, _ => [])
  for u in lots {
    for v in assignment.eligible[u] {
      if assignment.owner[u] == v {
        graph[v].push(u)
      } else {
        graph[u].push(v)
      }
    }
  }
  let (label, size) = exchange_classes(graph)
  let plan = []
  let mut seed = None
  for center in centers {
    plan.push(explain(rows, split, [center] + assignment.filled[center]))
    if size[label[center]] > 1 {
      audit.marks.push("variable")
      if seed is None ||
        audit.focus == center ||
        assignment.filled[center].contains(audit.focus) {
        seed = Some(center)
      }
    } else {
      audit.marks.push("forced")
    }
  }
  guard seed is Some(first) else {
    return Some((Unique, [plan], reason("unique")))
  }
  let cycle = exchange_cycle(graph, label, first)
  let alternative = assignment.owner.copy()
  for i, v in cycle {
    if alternative[v] >= 0 {
      alternative[v] = cycle[(i + 1) % cycle.length()]
    }
  }
  let second = plan.copy()
  let changed = []
  for i, center in centers {
    if cycle.contains(center) {
      let ids = [center] + lots.filter(u => alternative[u] == center)
      changed.append(ids[:])
      second[i] = explain(rows, split, ids)
    }
  }
  Some((Ambiguous, [plan, second], affected("ambiguous", rows, split, changed)))
}
