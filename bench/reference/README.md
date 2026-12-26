# Independent check with HiGHS

**200 synthetic ledgers, 200 matching classifications, 125 verified MoonBit assignments.** Each file has 4–30 rows in a single account and currency. All 3,550 rows use positive net amounts and the two sides of every ledger balance. A total-only check would miss all 115 impossible cases.

| Family | Impossible | Unique | Ambiguous |
| --- | ---: | ---: | ---: |
| mixed | 0 | 38 | 2 |
| ties | 0 | 3 | 37 |
| shift | 40 | 0 | 0 |
| rebalance | 36 | 3 | 1 |
| pair-only | 39 | 1 | 0 |
| Total | 115 | 45 | 40 |

The generator plants mixed splits and merges, randomizes refund and fee deductions, then shuffles both sources. **Ties** restricts amounts and days to increase collisions. **Shift** delays a credit by one day beyond its original window. **Rebalance** moves one minor unit between two rows on the same side. **Pair-only** tightens the group size cap to one. Labels are computed after these changes. For example, four rebalanced cases still had complete assignments.

## Why an edge model is sufficient

[check.py](check.py) constructs a binary variable for every batch–credit pair. A date-incompatible pair is fixed at zero. Each selected edge carries the smaller of the two endpoint amounts. At every vertex the flows must add up to that row's amount and its degree must lie between one and the group size cap.

In a valid split or merge, every leaf spends its entire amount on its one edge. Conversely, every vertex with two or more selected edges must be strictly larger than each neighbor because all amounts are positive. Each neighbor therefore spends its entire amount on this single edge. The feasible components are exactly the permitted pairs, splits and merges.

HiGHS solves this integer feasibility model. A second solve requires at least one binary variable to change, excluding precisely the first assignment. This distinguishes one solution from multiple solutions even when the two engines choose different valid witnesses. The script independently checks all returned edge vectors with integer arithmetic. It also verifies source coverage, IDs, group totals and distinctness of the MoonBit plans.

## Reproduce

From the module root with MoonBit and Node.js on PATH, use an isolated Python environment. The main library and normal test suite do not require SciPy.

```sh
venv=$(mktemp -d)
python3.11 -m venv "$venv"
"$venv/bin/python" -m pip install numpy==2.4.6 scipy==1.17.1
"$venv/bin/python" bench/reference/check.py
```

Observed with Python 3.11.0, NumPy 2.4.6, SciPy 1.17.1 (HiGHS 1.12.0), Node.js 22.22.0, moon 0.1.20261218 and moonc 1.0.0-rc3+59b6157b9. Seed `20261226`. Input SHA-256 `39728e02e4b06914b99293f2024f11a66f7be755952eec2ccdd28a00b3f00387`.

The script rebuilds the JS bridge in release mode in a temporary directory. Any discrepancy, MoonBit limit, solver timeout or indeterminate result fails the run. Budget is 200,000 steps per request, with a 10-second cap per MILP solve. HiGHS uses numerical tolerances, so this comparison deliberately keeps coefficients small. These counts apply only to this synthetic suite.
