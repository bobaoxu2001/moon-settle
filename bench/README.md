# Benchmark guide

Run from a Git checkout with Node.js 22+, the MoonBit toolchain and the `v0.1.0` tag available. The benchmark uses Node built-ins, Git and tar. It does not download packages. For shallow checkouts, fetch the comparison tag first with `git fetch origin tag v0.1.0`.

```sh
node bench/compare.mjs --check
node bench/compare.mjs > /tmp/settle-comparison.md
```

Both commands compile the tagged version and the current working sources in isolated temporary directories. Both use the same installed MoonBit compiler, release-mode JavaScript bridge and byte-identical JSON inputs. The first command fails on any new budget exhaustion outside the one-step stress case. The second command adds timings and displays any such abstentions for analysis. Each fixture is a single account and currency. See [fixtures.mjs](fixtures.mjs) for every request, including the refund, fee, date and search policy.

## Reading the results

**先看结论，再看用时。** `limit` 是预算内无法确定。旧版本提前停止时，即使运行更快，也没有解决同一个问题。步数衡量引擎消耗的搜索预算。排序、建索引、JSON 读写等开销需要从实测时间判断。

- **Truth** follows from the construction below. Every decisive label must agree with it. A limit is counted separately. Each returned plan is checked using JavaScript BigInt sums, source IDs, coverage, date windows, group limits and canonical edge sets. An ambiguous result requires two different valid assignments.
- **First fit** takes the first unused eligible equal-value credit in input order. It handles one-to-one matches only. A fit demonstrates feasibility. A stuck result is inconclusive. The column is a behavioral reference and has no timing or accuracy score.
- **Times** cover one complete call to `settle(raw)`, including input parsing, validation, search and output serialization. The script alternates engine order, warms each engine before timing, checks that every repeated output is deterministic, and excludes build time, host-side verification and file I/O. The median averages the middle two observations. The p95 uses nearest rank. Host load, garbage collection and JIT compilation affect results. Compare speed only for the same decision.
- **Scope** is a fixed regression suite of deliberately contrasting synthetic problems. Its counts describe these fixtures only. They do not estimate accuracy or throughput for an unseen ledger.

## Why these answers are known

| Family | Construction |
| --- | --- |
| Single and first-fit trap | In the trap the second batch can take only the first credit. Complete coverage forces the other pair. |
| Row conflict and total mismatch | Two batches compete for a single posting within the date window, or the totals differ by one unit. |
| Pair or merge | Either bank row can take the two smaller batches. The other takes the large batch. |
| Disjoint days | Only the corresponding date is within the lag window. |
| Distinct amounts and balanced gaps | Every value exceeds half the largest value, ruling out merges and splits. Moving one unit from the smallest credit to the largest preserves the total and breaks two matches. |
| Identical amounts and one-step cap | Swapping the first two credits produces a second solution. The one-step run must withhold its answer. |
| Merge and split | The leading billions encode piece types 1, 2 and optionally 4. A group of at most two pieces can reach 3 only as 1+2. At most three can reach 7 only as 1+2+4. Each piece also stores its group index in a different base-1000 position. No carry is possible. This forces the exact group in both directions. |
| Late conflict | Fourteen independent two-by-two swaps precede an imbalanced count by amount at day 14. The total still balances. With pairs only and zero lag there are too few 10-unit batches for the last four 10-unit credits. |
| Equal lots | Two 50-unit rows must match one 100-unit row. On one day, swapping lots between two centers yields a second plan. On 85 different days, each date forces its own two rows. |

To inspect any fixture in an offline lab with JSON import, write its request directly. This example exports the late conflict with merges.

```sh
node --input-type=module -e "import {cases} from './bench/fixtures.mjs'; console.log(JSON.stringify(cases.find(c=>c.name==='late conflict with merges').request))" > /tmp/late-conflict.json
```

The exported fixture allows two-piece merges and splits. On day 14, two 10-unit batches and three 30-unit batches face five 10-unit credits and two 30-unit credits. The totals are both 110. A 30 would need three tens to split, exceeding the cap. An isolated 5-unit pair on day 15 lowers the global minimum while preserving the conflict.

For a separate model and generated inputs, see the [HiGHS check](reference/README.md).
