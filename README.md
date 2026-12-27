# MoonSettle · 净额到账核对

[![Verify](https://github.com/bobaoxu2001/moon-settle/actions/workflows/ci.yml/badge.svg)](https://github.com/bobaoxu2001/moon-settle/actions/workflows/ci.yml)
[**一分钟试用**](https://bobaoxu2001.github.io/moon-settle/) · [**Try in English**](https://bobaoxu2001.github.io/moon-settle/#en) · [下载离线演示](https://github.com/bobaoxu2001/moon-settle/releases/latest/download/moon-settle.html) · [算法与证明](docs/algorithm.md) · [命令行工具](cli/README.md) · [接入指南](docs/integration.md) · [全解验证](https://github.com/bobaoxu2001/moon-settle/blob/v0.3.0/bench/reference/STABILITY.md) · [版本对照](https://github.com/bobaoxu2001/moon-settle/blob/v0.2.0/bench/results.md) · [独立求解器复核](https://github.com/bobaoxu2001/moon-settle/tree/v0.3.0/bench/reference)

**结算平台和银行之间没有共同流水号时，一组账究竟有几种配法？** MoonSettle 从毛额扣除退款和手续费，检查每笔记录能否在指定到账期限内恰好使用一次。支持一对一、合并到账和拆分到账。有歧义时，页面列出两份完整方案中的对应关系，用琥珀色标明差异。

A MoonBit library for net payouts and bank credits without shared IDs. It checks uniqueness under explicit time and group-size constraints. Money stays in integer minor units. The core and CSV adapter use only MoonBit core. All included ledgers are synthetic.

## 先查哪张回单？

[**试一次回单核查**](https://bobaoxu2001.github.io/moon-settle/#zh/review) · [**Try in English**](https://bobaoxu2001.github.io/moon-settle/#en/review) · [合成账本](examples/review-choice.json) · [MoonBit 接入示例](docs/integration.md#review)

一家店有三笔同日同额的结算，另有一笔金额不同的结算。第一张回单已排除 B01 → C01，账本还有四种配法。如果下一次只能核实一个配对，可以先比较两种结果。

| 核查对象 | 确认后剩余 | 排除后剩余 | 最坏情况 |
| --- | ---: | ---: | ---: |
| B01 → C02 | 2 | 2 | **2** |
| B02 → C02 | 1 | 3 | **3** |

选择「对比」后试试排除，再撤销。两次核查的差别可以直接在表格里看到。离线工作台里选择 **回单优先级**，可把建议带入凭证复核区。只有拿到原始回单后才能确认或排除。

该功能限于一对一核对，每侧最多 16 笔。排序只优化下一次核查。[独立枚举与反例](https://github.com/bobaoxu2001/moon-settle/blob/v0.6.0/bench/reference/REVIEW.md)记录了 2,997 条合成路径。相对按编号顺序，合计核查次数少了 9.81%，也有 623 条路径更长。实验假设每次都能得到可靠答案且成本相同，不能据此估计实际节省工时。

## 两份方案都同意，能直接入账吗？

打开离线页面，选择 **部分确定**。四批款项中，三笔各 5,000 分，另一笔 8,100 分。银行当天收到相同的四笔金额。三笔等额款项有六种排法。

| 方案 | B01 | B02 | B03 | B04 |
| --- | --- | --- | --- | --- |
| 默认方案 1 | C01 | C02 | **C03** | C04 |
| 默认方案 2 | C02 | C01 | **C03** | C04 |
| 针对 B03 的反例 | C01 | C03 | **C02** | C04 |

前两份都把 B03 配给 C03。点击 **查看另一配法**，第三份方案展示 B03 也可以配给 C02。只有 B04 → C04 在所有可行方案里都固定。

[直接看逐笔计数表](https://bobaoxu2001.github.io/moon-settle/#zh/2/3/counts)。B03 配给 C01、C02、C03 各出现 2 次，B04 配给 C04 出现 6 次。表格统计每个配对出现在多少种完整方案里。不能把这些次数当作实际付款概率。

在「凭证复核」中模拟两条有独立依据的记录。先确认 B01 → C01，再排除 B02 → C03。固定组数从 1 变成 2，最后四组全部确定。撤销第二条规则，多解立即恢复。真实使用时请仅录入原始凭证支持的关系。导入保存的结果时，程序会沿用输入和凭证规则重新计算，不验证凭证来源。

[原始账本](examples/partial.json) · [加了两条模拟凭证的账本](examples/reviewed.json) · [下载单文件 CLI](https://github.com/bobaoxu2001/moon-settle/releases/latest/download/moon-settle.cjs)

## 一笔容易配错的账

下载上面的 HTML，直接在浏览器打开，选择 **贪心陷阱**。页面内置编译后的 MoonBit 引擎，不需要服务器或联网。下表以分为单位。

| 天数 | 当天结算净额 | 当天银行入账 |
| --- | --- | --- |
| 第 1 天 | B01 共 10,000 | C02 共 6,000，C03 共 4,000 |
| 第 2 天 | B02 共 6,000，B03 共 4,000 | 无 |
| 第 3 天 | 无 | C01 共 10,000 |

如果直接将两笔 10,000 配在一起，第 1 天的两笔入账就要由第 2 天的结算来解释。**唯一可行的方案**是把 B01 拆给 C02 和 C03，再把 B02 和 B03 合给 C01。把「最多拆合笔数」调为 1，重新运行，合计仍相同，却无法配平。

- **多种解法**中两笔 5,000 分均可互换。将 C01 的天数从 2 改成 1，第二批款项尚未结算，只剩一种方案。
- **超出窗口**中第 1 天已结算 9,000 分，第 5 天才到账。页面显示累计缺口，可将窗口从 3 天改为 4 天试算。试算会影响所有分组。
- **导入 CSV** 可下载[批次模板](examples/batches.csv)和[入账模板](examples/credits.csv)，导入时沿用页面设置。也可以导入[同一示例的 JSON](examples/greedy-trap.json)。导出的证据文件含完整输入，请先脱敏。重新打开时只取输入，重新计算所有结果。

## 适用范围

优先使用可靠的共同编号。[Adyen 的结算明细](https://docs.adyen.com/reporting/settlement-reconciliation/transaction-level/settlement-details-report/)列出了银行付款参考号，[Stripe 的到账核对说明](https://docs.stripe.com/reports/payout-reconciliation)也区分平台余额变动时间和银行到账时间。使用前需统一时区、日期起点和币种精度，把剩余待核对数据整理成下述格式。已扣除退款和费用的净额可放入 gross，并把另外两项设为 0，避免重复扣减。

| 任务 | 可参考的 MoonBit 项目 |
| --- | --- |
| 按订单号核对电商明细、复查手续费舍入 | [Moon Reconcile](https://github.com/1923249243/moon-reconcile) |
| 从支付、退款和调整记录核对订单余额 | [LedgerWeave](https://github.com/sujy123456/project_3) |
| 检查 ISO 20022 支付指令、状态与银行对账单 | [MoonPay Flow](https://github.com/cstoooo/moonpay-flow) |
| 缺少共同编号，需判断整组拆合匹配是否唯一 | MoonSettle |

本项目只处理正净额、正入账、同账户同币种的完整核对。当前上限为两侧合计 256 行。暂不处理任意多对多划拨、换汇、负结算、部分配平、金额容差或厂商原始报表。唯一解只在给定输入与规则下成立，不能替代原始凭证。

## 从源码运行

安装 [MoonBit stable](https://www.moonbitlang.com/download)。构建离线页面还需要 Node.js 22 或更高版本。命令行参数可能留在历史记录中，示例使用合成数据。

```sh
git clone https://github.com/bobaoxu2001/moon-settle.git
cd moon-settle
moon check --deny-warn
moon test
moon run cmd/demo
moon run cmd/demo -- "$(cat examples/greedy-trap.json)"
node web/build.mjs
node cli/build.mjs
node dist/moon-settle.cjs --summary examples/reviewed.json
```

默认示例用两批净额 9,750 和 5,250 解释一笔 15,000 的入账。第二条运行命令复现上面的六行账本。两者都返回 `unique`。浏览器文件位于 `dist/moon-settle.html`。

## Library API

See [cmd/demo/moon.pkg](cmd/demo/moon.pkg) for a local import. Once the package is published on Mooncakes, use `moon add bobaoxu2001/moon-settle` and import `"bobaoxu2001/moon-settle" @settle`. The optional CSV package is `"bobaoxu2001/moon-settle/csv" @csv`.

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
    Ok([report]) if report.status == Unique =>
      println(@settle.verify_plan([batch], bank, policy, report.plans[0]) is Ok(_))
    _ => println("review")
  }
}
```

This prints `true`. Inspect the status of each account and currency separately. For a single report pass just its source rows to `verify_plan`. For a whole ledger concatenate one complete plan per partition. The verifier checks feasibility independently of the search. It cannot establish uniqueness. See the [public types](pkg.generated.mbti).

| Status | Plans | Interpretation |
| --- | ---: | --- |
| `Unique` | 1 | Only one complete assignment satisfies the rules |
| `Ambiguous` | 2 | At least two distinct assignments satisfy the rules |
| `Impossible` | 0 | No complete assignment satisfies the rules |
| `Limit` | 0 | Budget exhausted. A partial result cannot settle the question |

The JSON status is lowercase. Each report includes `expected`, `received`, `delta` (received minus expected), `steps` and `diagnosis`. Codes distinguish a total mismatch (`delta`), an impossible timeline (`window`), a row without a valid amount combination (`amount`), incompatible choices (`conflict`), a cutoff (`budget`), and the two successful classifications (`unique`, `ambiguous`). Diagnostic IDs identify affected rows. For late arrivals `min_window` gives a necessary lower bound. It may exceed 365. In v0.4.0, `diagnosis.min_window` is an integer or `null`. Older builds emitted a one-element array for a known bound. Update any code that indexed the array. Early arrivals cannot be repaired by increasing the window.

## Exact one-to-one counts

Use `pair_counts(batches, credits, policy, links~)` or `pair_counts_json(raw)` on at most 16 rows **per side** with `max_parts = 1`. The result contains `total` and `by_pair[i][j]` in input order. A positive cell equal to the total is fixed. A zero total means no complete matching. The typed API counts the entire request. The offline lab computes counts separately by account and currency when it has a feasible plan. The [algorithm](docs/algorithm.md) uses its own fixed size bound, independent of search fuel.

## Receipt priority

`review_pairs(batches, credits, policy, links~)` and `review_pairs_json(raw)` return the existing `counts` matrix plus `choices` sorted by how many plans could remain after one receipt check. Each choice contains `batch`, `credit`, `confirmed` and `excluded`. Counts use decimal strings in JSON. When the list is empty, `counts.total` distinguishes zero plans from one. The same size and policy limits as `pair_counts` apply. See the [typed example](docs/integration.md#review) and [CLI](cli/README.md#review-pairs).

## Review API

Supply optional `links` to `reconcile` and `verify_plan`. Use the same links when checking the returned plans. Each JSON link has exactly three fields, for example `{"batch":"B01","credit":"C01","required":true}`. True requires that edge and false forbids it. Up to 256 distinct pairs may reference existing IDs within the same account and currency. Invalid references fail validation. A valid set of facts can still result in `impossible`. The `evidence` diagnosis means the rules and data cannot be satisfied together. It does not identify a false receipt.

`stability[i]` describes the **whole group** at `plans[0][i]`. No plan means no labels.

| Label | What is known |
| --- | --- |
| `forced` | Every feasible plan contains exactly this group |
| `variable` | A complete plan exists in which at least one member changes |
| `unknown` | The two plans agree here and the budget ran out before proving stability |

Use `@settle.reconcile_json(raw, focus="B03")` or pass `focus` to the typed solver. For a variable group, this picks a second plan changing that group without changing the first plan or the rules. The CLI equivalent is `node dist/moon-settle.cjs --focus-row 3 examples/partial.json`. Expect exit 1 because the case still needs review. [CLI usage and privacy](cli/README.md) cover stdin, CSV and exit codes.

## Data contract

- `reconcile_json(raw)` takes an [input object](examples/greedy-trap.json) and returns either `{"reports":[...]}` or `{"error":"...","code":"..."}`. The five original fields are required. Only `links` is optional. Duplicate keys and unknown input fields fail. The raw limit is 524,288 UTF-16 units. `read_request(raw)` also accepts an exact `{input,output}` bundle up to 2,097,152 units. It discards the saved output and returns validated request JSON or an error object.
- `@csv.read_csv(batch_text, credit_text, policy)` returns the same request format. Decode both files as UTF-8. Use the exact columns and order in the templates. LF, CRLF, a leading BOM, quoted commas and doubled quotes are supported. Each record occupies one line. One table may contain just its header. Each file is limited to 524,288 UTF-16 units. The lab additionally limits files to 1 MiB per CSV and 2 MiB for JSON.
- Use decimal **strings** for JSON money fields and plain digits in CSV. No sign, separator, decimal point or leading zero except the value `0`. Each amount is at most 9,000,000,000,000,000 minor units. Net and credit must be positive. Totals fit in signed 64 bits at the row limit.
- IDs are unique across their entire side. IDs and accounts use 1–128 UTF-16 units. Avoid hidden controls and surrounding whitespace. Keys compare literally. Use three uppercase ASCII letters for currency. The caller sets the scale.
- Days are integers from 0 to 1,000,000. Every credit must arrive on or after each linked batch and within `window` (0–365 days inclusive). `max_parts` ranges from 1 to 6. `budget` allows 1–200,000 search steps per account and currency. The main search has priority. Group challenges spend the remainder with `steps + audit_steps <= budget`. Steps do not measure wall time. General exact cover can take exponential time.

### Error handling

Branch on the top-level `code` for rejected input. The JSON boundary distinguishes `too_large`, `invalid_json`, `invalid_shape`, `invalid_policy`, `invalid_rows`, `invalid_links`, `invalid_focus` and `count_scope`. The CSV adapter uses `invalid_csv`, `invalid_policy` and `too_large`. Detailed error text may contain input IDs. Keep it out of shared logs. The [CLI](cli/README.md) has a separate redacted error format and a counts-only `--summary-json` mode.

## Verification

| Check | Reproducible evidence |
| --- | --- |
| [Group stability](https://github.com/bobaoxu2001/moon-settle/blob/v0.3.0/bench/reference/STABILITY.md) | 439 synthetic requests at full budget. Of 671 variable groups, 275 appeared unchanged across the first two plans. A targeted witness changed each of the 671 |
| Evidence constraints | [7,936 cases](capacity_test.mbt) on all four targets. An independent Python sweep checked 52,488 three-state graphs. The suites overlap |
| Small exact cases | [1,146 ledgers](oracle_test.mbt) checked by graph enumeration, [4,900 date cases](pairs_test.mbt) by permutation, [2,430 lot cases](lots_test.mbt) by graph enumeration |
| [Independent HiGHS model](https://github.com/bobaoxu2001/moon-settle/tree/v0.3.0/bench/reference) | All 200 balanced ledgers agreed. 115 impossible, 45 unique, 40 ambiguous. All 125 returned plans passed integer checks |
| [Fixed comparison](https://github.com/bobaoxu2001/moon-settle/blob/v0.2.0/bench/results.md) | 19 of 20 decisions within budget, up from 11 in v0.1.0. Both versions abstain at the deliberate one-step cutoff |

In the archived v0.2.0 comparison, the 256-row equal-amount case fell from 57,536 to 257 charged operations. On a 255-row equal-lot merge the former version exhausted 50,000 steps. The new version finds two plans in 256 steps. Some small inputs take longer. These synthetic tests measure regression behavior and do not estimate field accuracy.

```sh
moon test --target all
node web/build.mjs
python3 bench/reference/check_review.py
node cli/build.mjs && node cli/test.mjs
python3 bench/reference/check_stability.py --exhaustive
node bench/compare.mjs --check
node bench/compare.mjs
```

Run the benchmark from a Git checkout with the v0.1.0 tag. [Method and fixtures](https://github.com/bobaoxu2001/moon-settle/tree/v0.3.0/bench) include setup instructions for the optional Python reference. CI builds and tests Wasm, Wasm GC, JS and native, then checks the packaged README example and runs the independent solver. Local verification used moon 0.1.20261218 and moonc 1.0.0-rc3.

## 试用反馈 · Feedback

**想帮忙试用？** 切换两份方案，看看 B03 的归属能否确定。哪一步让你改变了判断，或者想放弃？欢迎[直接在 MoonBit 社区回一句](https://github.com/moonbitlang/core/discussions/5375)，也可用下方问题单报告复现步骤。留言在 GitHub 公开，请只描述合成示例。试用页无上传入口，不收集操作记录。

Where did you get stuck? [Reply in the MoonBit discussion](https://github.com/moonbitlang/core/discussions/5375) or [run the two developer checks](docs/integration.md#quick-check). Please share only synthetic data.

[试用反馈 · Trial feedback](https://github.com/bobaoxu2001/moon-settle/issues/new?template=trial.yml) · [接入反馈 · Developer feedback](https://github.com/bobaoxu2001/moon-settle/issues/new?template=integration.yml) · [1,000 项模拟试用对照](https://github.com/bobaoxu2001/moon-settle/tree/v0.5.0/bench/sim/agents) · [100 项模拟回归测试 · Synthetic QA](https://github.com/bobaoxu2001/moon-settle/blob/v0.4.0/bench/sim/README.md)

## Credits and license

Original implementation developed with AI assistance for code, documentation and testing. The offline lab includes compiled [MoonBit core](https://github.com/moonbitlang/core) and its license notice. [Apache-2.0](LICENSE)
