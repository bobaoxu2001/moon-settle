# Which receipt should I check next?

MoonSettle ranks unresolved batch–credit pairs by the larger of the two counts left after a reliable yes or no. It minimizes that number for **one question**. In the synthetic experiment below, following that rule to completion took 19,015 checks versus 21,083 in ID order, a reduction of 9.81%. On 623 of the 2,997 paired paths, following the ranking took **more** checks.

## Reproduce

From the repository root, with MoonBit, Node.js and Python 3 on PATH, run

```sh
node web/build.mjs
python3 bench/reference/check_review.py
```

The [checker](check_review.py) uses Python's standard library and calls the compiled MoonBit `reviewPairs` export through one local Node.js process. It stops on the first mismatch. The run below used Python 3.11.0, Node.js 22.22.0 and moon 0.1.20261218.

## Independent checks

Every batch has gross 105, refund 2 and fee 3. Every credit has amount 100. Account, currency and day match throughout. With `max_parts=1`, possible plans are exactly the permutations of the credits that respect the links.

Python lists those permutations directly. For each pair it counts the plans that contain it and the plans that omit it in separate passes. It compares the complete matrix in input order, the total, both branch counts and every position in the ranked list. Only pairs present in some but not all plans are eligible. Ties use batch ID, then credit ID, each in MoonBit's shortlex order (UTF-16 length, then code units). Source rows are deliberately out of ID order.

* **All 512 forbidden-edge graphs on 3 × 3 rows** gave 265 impossible, 150 unique and 97 ambiguous results. The checker compared 495 ranked pairs. Impossible and unique cases both had empty lists, with totals of zero and one respectively.
* **The complete 16 × 16 graph** has 16! plans, and each pair occurs in 15! of them. The checker verifies all 256 choices, including ties such as B2 before B10. A 17 × 17 ledger and a request with `max_parts=2` must both return `count_scope`.

## Following both strategies until one plan remains

Using a single `random.Random(20261228)` stream, the checker generates 32 ledgers at each size in ascending order. In row-major order it forbids each pair when the next `random()` result is at least 0.65. The two impossible and three unique ledgers need no decision tree. All 91 ambiguous ledgers enter the comparison.

* **ID order** asks about the first unresolved pair in batch and credit ID order. This baseline also skips every forced or impossible pair.
* **Ranked** asks about the first pair returned by MoonSettle. On 58 ledgers the worst outcome of its first question left strictly fewer plans than ID order. On the other 33 they tied.

For both strategies the checker explores both answers at every step. It adds the answer as a link, filters the enumerated permutations independently, and compares the bridge result again, including at the leaves. Each feasible permutation serves once as the assumed truth in both trees. A check is one binary question. Each pair of path lengths ends at the same permutation.

| Size | Ambiguous ledgers | Paired paths | ID checks | Ranked checks | Ranked shorter | Equal | Ranked longer |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 4 × 4 | 27 | 142 | 400 | 379 | 35 | 88 | 19 |
| 5 × 5 | 32 | 569 | 2,912 | 2,705 | 231 | 236 | 102 |
| 6 × 6 | 32 | 2,286 | 17,771 | 15,931 | 1,291 | 493 | 502 |
| **Total** | **91** | **2,997** | **21,083** | **19,015** | **1,557** | **817** | **623** |

The totals give greater weight to ledgers with more feasible permutations. Comparing sums separately within each ledger, the ranking took fewer checks on 63 ledgers and tied on 28. These results assume every question can be answered correctly at equal cost. They measure neither elapsed time nor human effort. They do not establish a real-world distribution over plans or optimality of a whole decision tree.

## Two paths to inspect

**A shorter path.** In 4 × 4 sample 1, forbid B3 → C3 and B1 → C1. There are 14 feasible plans. ID order starts with B1 → C2, splitting them 4 and 10. The ranking starts with B1 → C3, splitting them 6 and 8. For the plan where B1 through B4 receive C3, C1, C4 and C2 respectively, the ranking reaches a unique plan after three questions. ID order takes four.

**A longer path.** In 4 × 4 sample 0, forbid B3 → C3, B3 → C1 and B1 → C3. Suppose B1 through B4 receive C1, C2, C4 and C3. Both strategies first confirm B1 → C1 and narrow eight plans to four. ID order checks B2 → C2, a 1–3 split whose yes answer immediately settles the case. The ranking checks B2 → C3, a 2–2 split. Its no answer still leaves two plans, so it needs a third question.
