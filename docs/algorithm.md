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
