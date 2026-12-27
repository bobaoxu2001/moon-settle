# How MoonSettle decides uniqueness

A **plan** covers every row in a single account and currency exactly once. Each group has one row on one side and one to K on the other. The two sums must agree. Each linked credit date must lie in the closed interval from batch date to batch date plus W. IDs distinguish two equal payments. Reordering groups or members never changes the plan.

The engine checks the whole input and partitions by account and currency. A nonzero difference between credits and net payouts proves impossibility. All rows below are positive, so a balanced nonempty partition has at least one row on each side.

## 1. A time bound before matching

Imagine that an amount of 500 is 500 units that can move separately. Let B(k) and C(k) be the dates of unit k in the two lists sorted by date, starting at k = 1. A legal plan must satisfy both inequalities for every k.

- **B(k) ≤ C(k)**. Otherwise, by C(k) at least k units have arrived while fewer than k have been settled. Increasing W cannot fix this.
- **C(k) ≤ B(k) + W**. Otherwise, by the deadline for the first k settled units, fewer than k units have arrived.

[The implementation](../diagnosis.mbt) walks two ordered lists, subtracting the smaller remaining amount each time. At least one row ends at each step. The scan takes linear time after sorting, even at the maximum amount. A failed bound identifies a date cutoff via two IDs. Their presence in the diagnostic does not assign them to each other.

When only the second inequality fails, the maximum lag C(k) − B(k) is a **lower bound** on a usable window. For example, two 5-unit batches on day 0 and credits of 4 and 6 on day 4 give a lower bound of four days. Even a 365-day window cannot partition those rows under the permitted group shapes.

## 2. Two ordered reductions

**Pairs.** With equal counts, a one-part cap forces pairs. The same holds if twice the smallest amount exceeds the largest. [Sort by amount, day and ID](../pairs.mbt) on each side. Unequal multiplicities of an amount are a contradiction. Within an amount, the time inequalities for equal-size rows prove that a feasible pairing exists exactly when the sorted pairing works.

To test uniqueness, try exchanging adjacent equal-amount partners. Suppose a second plan differs. There is a cut k between rows k and k+1 where the first k batches no longer take exactly the first k credits. Some earlier batch takes a later credit, and some later batch takes an earlier credit. Sorted dates then imply C(k+1) ≤ B(k) + W and C(k) ≥ B(k+1), now using row ranks. The opposite bounds already hold in the sorted pairing. Therefore swapping just these two neighbors works. One successful swap supplies a second complete witness.

**Equal lots.** Suppose every row on the longer side has amount u and every row on the shorter side has amount at least u. A row of amount a on the shorter side needs precisely a/u lots. A fractional count or a count above K is impossible. Expand each row into that number of equal slots in date order. The time inequalities now certify the ordered assignment. Swaps within one row only permute its slots. Any change in membership crosses a boundary between two rows, so the cut argument above applies at that boundary. [The scan](../lots.mbt) checks these boundaries in either direction and retains one valid exchange. Both reductions take O(n log n) time including sorting and O(n) extra space.

## 3. General splits and merges

[Candidate generation](../candidates.mbt) visits every possible singleton, using a date index to restrict the opposite rows. A pair is emitted only around its batch. With multiple parts, each part must be strictly smaller than the center. Increasing candidate indices enumerate each subset once. When the sum of the largest remaining permitted parts is too small, the branch cannot succeed. With one slot left, binary search finds the first exact complement. Every tied row remains eligible.

Treat each row as a vertex and each candidate group as a hyperedge. A feasible plan is an exact cover. An isolated row proves failure. No group spans two connected components, so every component must balance and admit a cover. [Search](../cover.mbt) chooses the first uncovered row in static order of increasing candidate count, then visits every compatible group that contains it. Every cover contains exactly one such group. This partitions the search without counting permutations twice.

Keep at most two covers per component. A single impossible component rules out the entire plan. If all components have a cover, changing one component with two covers yields a second global plan. When every component has exactly one cover the union is unique. A highlighted difference compares the two shown plans only. There may be other differences across unseen plans.

## 4. Work limits and verification

The general search can grow exponentially. With n rows, g candidates and part cap K, storing groups and incidences takes O(n + gK) space. Each candidate requires at least one charged extension. A partition shares one counter across all its components.

| Path | Charged operations |
| --- | --- |
| Pairs | Each sorted pair check, each group produced in the first plan and each attempted adjacent swap |
| Equal lots | Each center count, each assigned lot and each attempted boundary swap |
| General | Each opposite row in the date range scanned, each subset extension and each cover option visited |

Validation, the cumulative time check, sorting, binary search, traversing incidences and formatting are outside the counter. A time contradiction can therefore use zero steps. A budget controls search work and gives no elapsed-time guarantee. A cutoff returns no partial plan, even when one witness is already known. Input permutation does not change the search order.

[verify_plan](../verify.mbt) consumes IDs independently, checks every date edge and recomputes both sums from the original rows. It establishes feasibility only. To audit uniqueness, see the [exhaustive graph oracle](../oracle_test.mbt), [pair permutations](../pairs_test.mbt), [equal-lot graph tests](../lots_test.mbt) and the [independent integer feasibility model](https://github.com/bobaoxu2001/moon-settle/tree/v0.2.0/bench/reference).

## 5. Evidence and group stability in 0.3.0

A fact fixes the presence or absence of one batch–credit edge. It does not fix every other member of a split or merge. [Input validation](../evidence.mbt) requires distinct pairs whose endpoints exist in a common partition. For a required edge, any candidate containing either endpoint must contain both. For an excluded edge, no candidate may contain both. Every candidate is a star with a singleton center, so every opposite-side pair inside it is linked. Applying these filters before computing components preserves exactly the legal covers.

### A test over all feasible covers

The initial two witnesses establish ambiguity. A group missing in the second witness is immediately variable. A group common to both still needs a proof.

1. A unique component fixes all its groups. An incident row having just one candidate also fixes that group.
2. For each undecided group, [temporarily exclude that exact candidate](../cover.mbt) in its component and search for one complete cover. Finding one proves that every omitted original group is variable. Retain any witness that changes the requested group. Exhausting the search without a cover proves the excluded group forced.
3. A budget cutoff leaves unresolved groups unknown. The full-ledger verdict and the two original witnesses remain available. The extra visits count as `audit_steps` and draw on unused search budget. Classification takes precedence over group analysis. The sum of both counters never exceeds the partition budget.

Excluding a group and forbidding one edge are different operations. A legal alternative may retain one member of a split while changing the others. Search must also continue after a failed first branch. The [four-solution regression](../evidence_test.mbt) checks a case where both displayed plans contain B2–C4 but two other plans omit it.

For the ordered reductions with no facts, a change in a group's members crosses at least one of its two outer boundaries. Checking both neighboring exchanges therefore classifies that group. After finding the first swap, the remaining constant-time boundary checks are folded into construction of the first plan. They require no further cover search.

### Fixed capacities with evidence

Additional exclusions can break the sorted interval argument. For equal lots or pair-only ledgers, [the capacity solver](../capacity.mbt) creates a bipartite graph with one vertex per actual row. Each lot needs one center. Its eligible centers respect time, amount and every required or forbidden edge. Center capacity is its amount divided by the lot value, or one in the pair reduction. Total capacity equals the number of lots.

A breadth-first augmenting path either finds a spare slot or proves the visited lots cannot all be placed. At failure, every reachable center is full and all its occupants are reachable. The unplaced lot increases demand by one with no additional capacity. The implementation assigns constrained lots first and charges each examined eligibility pair and each traversed option. Building the graph takes O(n²) time at most. Augmentations take O(L(V + E)) time in the worst case for L lots, V vertices and E eligible edges. Adjacency and the exclusion matrix together require O(V²) space.

Orient each assigned edge from center to lot and every other eligible edge from lot to center. Rotating a directed cycle preserves all capacities. Conversely, two complete assignments have identical degrees at each vertex, so their difference decomposes into alternating cycles. A center's group can change precisely when the center lies on a cycle. Two graph traversals find the strongly connected components in O(V + E). A breadth-first return path gives a shortest cycle through a selected variable center, producing a complete second plan. Multiple slots of one center never create artificial ambiguity.

### Focused witnesses

Supply a batch ID via `focus` to request a counterexample to its first-plan group. Ordered cases select an exchange at that group's boundary. The capacity solver selects its center. General exact cover substitutes one complete alternative in the relevant component. Other components keep their first cover. Focus chooses among proven witnesses without adding evidence or changing the first plan, group labels, status or step counts. Only a `variable` group guarantees a changed second witness.

The [independent verification](https://github.com/bobaoxu2001/moon-settle/blob/v0.3.0/bench/reference/STABILITY.md) counts all possible assignments for small ledgers and checks which edges survive intersection across the entire set. It also replays targeted witnesses and checks the exact ID differences.

## 6. Exact counts on small one-to-one ledgers

`pair_counts` answers a different question from finding two witnesses. It counts all complete bijections and, for each batch and credit, the number containing that edge. The caller opts into this calculation with `max_parts = 1` and at most 16 rows on each side. The solver's step budget is range-checked but does not truncate this separate bounded calculation. Unequal side lengths give zero assignments.

A candidate edge needs matching account, currency and net amount, an admissible lag, and no exclusion. For each required pair, an edge must use both endpoints or neither. These conditions are sufficient because each matching is bijective.

In input order, let a mask S denote credits used by the first |S| batches. Start the forward count F[∅] at one. For each unused eligible credit j for batch |S|, add F[S] to F[S ∪ {j}]. Every prefix has a unique predecessor with its last pair removed. Hence F[full] counts all complete plans once.

Set R[full] to one and sum successor counts in reverse mask order. For the transition from S to S ∪ {j}, add F[S] × R[S ∪ {j}] to the cell (|S|, j). Each full plan containing that pair has exactly one prefix mask at that position. Unreachable prefixes contribute zero. Every row and column therefore sums to the total. Each nonzero cell equal to the positive total is forced. When the total is zero there are no forced pairs.

The two passes take O(n 2ⁿ) time and O(2ⁿ + n²) space after eligibility checks. No count or intermediate product exceeds 16! = 20,922,789,888,000. Counts are exact Int64 values, represented as decimal strings on the wire. Counts describe possibilities under the supplied restrictions and carry no probability model. The typed call covers the whole request. The offline display calls it separately for each eligible account and currency.

## 7. Which binary question should come next?

For one unresolved pair, let N be the number of complete assignments and k the number containing that pair. A reliable confirmation leaves k assignments. An exclusion leaves N − k. These two sets are disjoint and cover the current assignments. The answers need no further search once the pair-count matrix is available.

`review_pairs` returns the [counts](../pair_counts.mbt) and [ranks](../review.mbt) exactly the pairs with 0 < k < N. The first question minimizes max(k, N − k) because every eligible single-pair question appears in the list. A tie is resolved by batch ID, then credit ID, each in MoonBit's default string order (UTF-16 length first, then code units). Ranking adds O(n² log n) time and O(n²) space after counting. Zero plans and one plan each yield an empty list. Inspect the total before deciding what to do.

This criterion assumes a single yes/no answer is accessible and equally costly for each pair. It gives no probability and can take more questions over a full sequence. The [independent experiment](https://github.com/bobaoxu2001/moon-settle/blob/v0.6.0/bench/reference/REVIEW.md) follows every branch for both ID order and ranked order on fixed synthetic cases, including an example where ID order wins. Evidence must come from outside the solver. When no original receipt is available, leave the question unanswered.
