# moon-settle

[![Verify](https://github.com/bobaoxu2001/moon-settle/actions/workflows/ci.yml/badge.svg)](https://github.com/bobaoxu2001/moon-settle/actions/workflows/ci.yml)

Reconcile net payouts with bank credits when the two sources have **no shared transaction ID**. The library checks complete assignments within each account and currency. It returns one witness for a unique match and two competing witnesses for an ambiguity. All examples are synthetic.

**中文速览**　结算批次扣除退款和手续费后，可能合并入账或分几笔到账。每条记录都要用一次，不能把同一笔钱重复分配。若有多种解释，工具会列出两种供人工复核。所有金额都按最小货币单位计算。

## Run locally

Install the [MoonBit stable toolchain](https://www.moonbitlang.com/download). The library uses only MoonBit core. Tested with moon 0.1.20261218 and moonc 1.0.0-rc3.

```sh
git clone https://github.com/bobaoxu2001/moon-settle.git
cd moon-settle
moon check --deny-warn
moon build
moon test
moon run cmd/demo
```

The example deducts refunds and fees from two payouts. The batch totals of 9,750 and 5,250 explain a single bank credit of 15,000 in CNY minor units. Expect `unique`, zero delta and a group linking S1 and S2 to C1.

### Offline browser lab

With Node.js 22 or later, run `node web/build.mjs`, then open **dist/moon-settle.html**. The file embeds the same MoonBit engine compiled to JavaScript. Once built, it needs no server. The [CI workflow](https://github.com/bobaoxu2001/moon-settle/actions/workflows/ci.yml) also provides a downloadable artifact named `moon-settle-offline` on successful runs.

选择「多种解法」。第 1 天和第 2 天各有一笔净额 5,000 分的结算。银行在第 2 天和第 3 天各收到 5,000 分，两种配对都成立。把 C01 的天数从 2 改成 1，点击「运行核对」。此时 B02 还未结算，C01 只能归给 B01。再试试「超出窗口」，看看为什么合计相同仍然可能无解。

## Library

To use a published version, run `moon add bobaoxu2001/moon-settle` and add `"bobaoxu2001/moon-settle" @settle` to the import block in your package's `moon.pkg`. For a local checkout see [cmd/demo/moon.pkg](cmd/demo/moon.pkg).

```mbt
fn main {
  let batch : @settle.Batch = {
    id: "S1", account: "shop", currency: "USD", day: 1,
    gross: 10000L, refund: 500L, fee: 30L,
  }
  let bank : Array[@settle.Credit] = [
    { id: "A", account: "shop", currency: "USD", day: 2, amount: 7000L },
    { id: "B", account: "shop", currency: "USD", day: 4, amount: 2470L },
  ]
  let policy : @settle.Policy = { window: 3, max_parts: 2, budget: 50000 }
  match @settle.reconcile([batch], bank, policy) {
    Ok([report]) => println(report.plans.length())
    _ => println("check input")
  }
}
```

This prints `1`. Inspect `report.status` before acting on any plan. See the [generated public API](pkg.generated.mbti) for all types.

| Status | Plans | Interpretation |
| --- | ---: | --- |
| `Unique` | 1 | Exactly one complete assignment under these constraints |
| `Ambiguous` | 2 | At least two distinct assignments. Obtain independent evidence |
| `Impossible` | 0 | No complete assignment under this policy, even if totals agree |
| `Limit` | 0 | Search budget exhausted. Uniqueness remains undecided |

## JSON interface

`reconcile_json` takes one document and returns either `{"reports":[...]}` or `{"error":"..."}`. The demo also accepts a single JSON argument. Only pass synthetic inputs on a command line. Commands may be logged.

```sh
moon run cmd/demo -- '{"window":2,"max_parts":2,"budget":50000,"batches":[{"id":"S","account":"shop","currency":"USD","day":0,"gross":"100","refund":"3","fee":"2"}],"credits":[{"id":"C","account":"shop","currency":"USD","day":1,"amount":"95"}]}'
```

- Supply all fields shown above. Unknown fields and duplicate JSON keys are errors. The input limit is 524,288 UTF-16 code units.
- Supply money as unsigned decimal **strings** with no leading zeros except `"0"`. Each field is at most 9,000,000,000,000,000 minor units. Both net payouts and bank credits must be positive. Delta equals received minus expected and can be negative. Totals stay within signed 64-bit range even at the row limit.
- Use 1–256 total rows. IDs must be unique across their whole side. IDs and accounts have 1–128 UTF-16 units. Avoid controls, hidden formatting, and edge whitespace. Keys are compared literally. Normalize source identifiers before importing. Currency is a three-letter uppercase code with a consistent scale supplied by the caller.
- Use integer days 0–1,000,000 from the same origin, an inclusive posting window of 0–365 days, a group limit of 1–6 rows on the larger side and 1–200,000 steps per account and currency. Each credit must arrive on or after every batch in its group.
- The engine supports one-to-one, one-to-many and many-to-one groups. It excludes general many-to-many transfers, FX conversion, negative payouts, partial reconciliation and tolerance-based rounding. A unique result is evidence about a model. Check the source data before bookkeeping.

## How it decides

1. Validate the entire request. Partition by account and currency and sort both sides by their own IDs. A nonzero delta rules out full coverage immediately.
2. Generate exact-sum groups around each singleton. Positive amounts allow early pruning. Keep a one-to-one match only in the batch-centered pass.
3. Use each source row as a column of an exact-cover problem. Pick the uncovered row with the fewest initial candidates, explore each compatible group and undo it on backtracking. Each full solution takes exactly one branch at this pivot. Changing the order of the same groups cannot create another solution.
4. Stop after two complete solutions. Charge one step for each opposite row examined, each subset extension tried, and each cover option visited. If the next step would exceed the budget, discard partial evidence. Time can grow exponentially. The cap counts search operations, not milliseconds.

[oracle_test.mbt](oracle_test.mbt) checks 1,146 small ledgers using a separate enumeration of bipartite graphs. It verifies distinctness, dates, every row's use and all witness amounts. [reconcile_test.mbt](reconcile_test.mbt) also interrupts a search at every budget below completion and checks account isolation. Run `moon test --target all` with Node.js and a native toolchain to exercise Wasm, Wasm GC, JS and native.

## Credits and license

Original implementation developed with AI assistance for code, documentation and testing. The solver uses the standard exact-cover formulation with a bounded backtracking search. The offline lab includes compiled [MoonBit core](https://github.com/moonbitlang/core). No bank connection, external service or private dataset is required.

[Apache-2.0](LICENSE)
