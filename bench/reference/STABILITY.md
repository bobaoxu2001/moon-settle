# Checking stability across every feasible plan

**The bridge produced a complete counterexample for each of the 671 variable groups.** In 275 cases, the two default plans agreed on the group. Requesting a second plan specifically for that group revealed a different valid assignment.

[check_stability.py](check_stability.py) tested the compiled JS bridge on 439 synthetic requests, including 329 with nonempty evidence. One request spans three account and currency partitions. At a budget of 200,000 steps per partition, the independent counts agreed with all 441 reports. The checker verified all 460 returned plans and all 1,088 first-plan groups.

| Run | Reports | Impossible | Unique | Ambiguous | Limit | Forced groups | Variable groups | Unknown groups |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Full budget | 441 | 169 | 84 | 188 | 0 | 417 | 671 | 0 |
| 1,288 smaller-budget requests | 1,298 | 169 | 85 | 235 | 809 | 428 | 779 | 58 |

The smaller budgets probe the boundaries of search and audit work recorded in the full run. Each report must stay within `steps + audit_steps <= budget`. A search cutoff must return no plan or labels. An `unknown` label requires an exhausted budget and a group shared by both witnesses. All definitive labels are checked against the full solution space, even on a restricted budget.

## Targeted counterexamples

For every `variable` group in the first plan, the checker calls `illustrate(raw, batchId)` with its first batch ID. The target must belong to a different group in the new second plan. Both plans must be complete and respect all source rows, amounts, dates and evidence. The diagnostic must list exactly the batch and credit IDs whose group membership changed. The checker compares groups by their edges, so reordering IDs cannot pass as a change.

The first plan, classification, stability labels, search and audit step counts, and all unrelated partitions must stay unchanged. These checks passed for all 671 full-budget targets and all 779 smaller-budget targets.

## Independent calculation

Python enumerates each batch's eligible credit subsets, applying required and forbidden links, dates and the part cap. Each edge carries the smaller endpoint amount. As [shown for the edge model](README.md#why-an-edge-model-is-sufficient), conservation and positive amounts force every selected component to be a pair, split or merge.

The state tracks the next batch and each credit's remaining amount and available slots. Memoization lets different prefixes share the same suffix calculation. Each state sums the exact number of completions and intersects the edges present in every successful branch. A group is forced precisely when all its edges survive this intersection. Those edges already exhaust every member's amount.

A separate pass consumes each source ID once per plan and checks group shape, dates, totals, links and distinctness. Cases include 12 equal pairs with 12! possible plans, five-center exchange cycles, mixed splits and merges, independent ambiguities, changing windows and amounts whose totals exceed JavaScript's safe integer range. The bridge accepted 256 valid links and rejected all 12 malformed requests, including 257 links, repeated pairs and links crossing partitions.

## Reproduce

Run from the module root with MoonBit and Node.js on PATH. Python uses only the standard library. The build goes to a temporary directory.

```sh
python3 bench/reference/check_stability.py
```

To also exhaust every combination of omitted, required and forbidden edges on four small ledgers, run the following command.

```sh
python3 bench/reference/check_stability.py --exhaustive
```

This sweep covers three equal pairs, two equal splits, two equal merges and a mixed ledger with amounts `[1, 2, 3]` on each side. Two graphs have nine edges each (3×3). The others have eight each (2×4 and 4×2). That gives 2 × 3⁹ + 2 × 3⁸ = 52,488 inputs. Among them, 45,927 were impossible, 6,050 unique and 511 ambiguous. The checker verified 7,072 default plans, 15,365 forced groups and 1,060 variable groups, with one targeted counterexample per variable group.

Observed with Python 3.11.0, Node.js 22.22.0, moon 0.1.20261218 and moonc 1.0.0-rc3+59b6157b9. Seed `20261227`. The 439 full-budget and 12 invalid inputs have SHA-256 `da95dfa5958bbec356bdab76631af79be0b774a634c09b6da37964949bd3582c`. Adaptive probe counts and the selected witnesses can change with the solver. These results apply to the synthetic suite.
