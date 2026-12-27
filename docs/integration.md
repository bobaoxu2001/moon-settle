# 在自己的 MoonBit 项目中接入 MoonSettle

<a id="quick-check"></a>

## Quick check · 两次运行看懂凭证的作用

With [MoonBit](https://www.moonbitlang.com/download), Git and Node.js installed, run these commands in a POSIX shell. They use only the two synthetic examples in the tagged source.

```sh
git clone --depth 1 --branch v0.6.0 https://github.com/bobaoxu2001/moon-settle.git
cd moon-settle
moon run cmd/demo --target js -- "$(cat examples/partial.json)"
moon run cmd/demo --target js -- "$(cat examples/reviewed.json)"
```

Compare `reports[0]` in the two JSON outputs. Both have zero `delta`. The first is `ambiguous` with only B04 marked `forced`. The second adds two evidence rules and becomes `unique` with all four matches fixed. To inspect how a match is checked, see [the focused example](#focus).

两次运行的金额差额都是零。第一份只有 B04 的配对固定，第二份加入两条模拟凭证后，四笔配对才全部确定。

[Tell us where you got stuck · 在社区原帖留言](https://github.com/moonbitlang/core/discussions/5375). Include the example, target and MoonBit version if useful. Keep private data out of public replies.

要[导入两张 CSV 表](#csv)、[重新打开存档](#replay)、[验算多账户账本](#partitions)、[查看指定批次的另一种配法](#focus)或[选择下一张回单](#review)，选下面对应的一段即可。每段都是独立的 `main.mbt`，使用合成数据，不读取文件或访问网络。

## 准备一个调用包

在已依赖 MoonSettle 的模块中创建 `cmd/check`。使用源码时，可以直接在本仓库的同名目录试跑，模块名和导入路径相同。把以下内容写入 `cmd/check/moon.pkg`，第二例删去 CSV 导入行，第三至五例只需保留第一行核心库导入。

```text
import {
  "bobaoxu2001/moon-settle" @settle,
  "bobaoxu2001/moon-settle/csv" @csv,
  "moonbitlang/core/json",
}
pkgtype(kind: "executable")
```

把一个示例写入 `cmd/check/main.mbt`，从模块根目录执行 `moon run cmd/check`。类型化接口返回 `Result`，JSON 接口返回字符串。先判断输入是否有效，再处理每个账户和币种的核对状态。各字段的上限和单位见[数据约定](../README.md#data-contract)。

<a id="csv"></a>

## 1. 从两张 CSV 表得到核对结果

这笔批次的毛额是 120 个最小货币单位，扣除退款 17 和手续费 3 后，正好对应两笔入账 60 和 40。两个 CSV 文本均已解码为 UTF-8。避免让表格软件把编号转成数字，尤其要保留开头的零。

```mbt
fn main {
  let batches =
    #|id,account,currency,day,gross,refund,fee
    #|001,store,CNY,1,120,17,3
  let credits =
    #|id,account,currency,day,amount
    #|C1,store,CNY,1,60
    #|C2,store,CNY,2,40
  let policy : @settle.Policy = { window: 1, max_parts: 2, budget: 5000 }
  let request = @csv.read_csv(batches, credits, policy)
  let parsed = @json.parse(request[:]) catch {
    _ => {
      println("invalid JSON")
      return
    }
  }
  if parsed is { "error": _, .. } {
    println(request)
  } else {
    println(@settle.reconcile_json(request))
  }
}
```

预期报告为 `unique`，`expected` 和 `received` 均为字符串 `"100"`。将记录 `C2` 的编号改为 `C1`，可以看到入账表第 3 行的重复编号提示。示例先检查 `error` 字段，避免把错误对象作为新请求提交。CSV 只承载流水，另有凭证时将验证过的 `links` 作为请求字段传入。

<a id="replay"></a>

## 2. 重算一份含旧输出的证据包

存档中故意写入了错误的旧结论。先用 `read_request` 恢复输入，再交给 `reconcile_json`。传入同一个请求的原始 JSON 也可以。

```mbt
fn main {
  let saved =
    #|{"input":{"window":0,"max_parts":1,"budget":5000,
    #|"batches":[{"id":"B","account":"shop","currency":"CNY","day":1,"gross":"8","refund":"0","fee":"0"}],
    #|"credits":[{"id":"C","account":"shop","currency":"CNY","day":1,"amount":"8"}],
    #|"links":[{"batch":"B","credit":"C","required":true}]},
    #|"output":{"reports":[{"status":"impossible"}]}}
  let raw = @settle.read_request(saved)
  let parsed = @json.parse(raw[:]) catch {
    _ => {
      println("invalid JSON")
      return
    }
  }
  if parsed is { "error": _, .. } {
    println(raw)
  } else {
    println(@settle.reconcile_json(raw))
  }
}
```

预期新结论为 `unique`。将 `required` 改为 `false` 会排除唯一可用的关联，新结论变为 `impossible`。这个过程能检验输入在给定规则下的可行性，凭证来源仍需另行核实。

<a id="partitions"></a>

## 3. 拼接多个分区的方案再验算

一个报告对应一个账户和一种币种。若把整份流水交给 `verify_plan`，就要从每个报告中选取一份完整方案。这里采取保守策略，遇到非唯一结果就停止自动处理。

```mbt
fn main {
  let bs : Array[@settle.Batch] = [
    { id: "A", account: "east", currency: "CNY", day: 0, gross: 8L, refund: 0L, fee: 0L },
    { id: "B", account: "west", currency: "EUR", day: 0, gross: 5L, refund: 0L, fee: 0L },
  ]
  let cs : Array[@settle.Credit] = [
    { id: "X", account: "west", currency: "EUR", day: 0, amount: 5L },
    { id: "Y", account: "east", currency: "CNY", day: 0, amount: 8L },
  ]
  let p : @settle.Policy = { window: 0, max_parts: 1, budget: 5000 }
  match @settle.reconcile(bs, cs, p) {
    Err(msg) => println(msg)
    Ok(reports) => {
      let all : Array[@settle.Group] = []
      for r in reports {
        guard r.status == Unique else {
          println("review")
          return
        }
        all.append(r.plans[0][:])
      }
      println(@settle.verify_plan(bs, cs, p, all) is Ok(_))
    }
  }
}
```

预期输出 `true`。试把最后一次调用的 `all` 改为 `reports[0].plans[0]`，会得到 `false`，因为另一个分区还有未使用的行。只验一个分区时，按报告的 `account` 和 `currency` 同时筛选两侧记录及凭证。双方各自的 ID 必须在全账本内唯一。

<a id="focus"></a>

## 4. 让第二份方案展示指定批次的变化

四批等额结算中，原始凭证仅确认 `B1` 对应 `C1`。只比较默认展示的两份方案容易漏掉其他歧义。使用 `focus` 指定想检查的批次，并把求解时的所有凭证一并交给独立验算器。

```mbt
fn main {
  let bs : Array[@settle.Batch] = ["B1", "B2", "B3", "B4"].map(id => {
    id, account: "shop", currency: "CNY", day: 1, gross: 5L, refund: 0L, fee: 0L,
  })
  let cs : Array[@settle.Credit] = ["C1", "C2", "C3", "C4"].map(id => {
    id, account: "shop", currency: "CNY", day: 1, amount: 5L,
  })
  let p : @settle.Policy = { window: 0, max_parts: 1, budget: 5000 }
  let links : Array[@settle.Link] = [{ batch: "B1", credit: "C1", required: true }]
  match @settle.reconcile(bs, cs, p, links~, focus="B4") {
    Ok([r]) if r.status == Ambiguous => {
      let changed = r.diagnosis.batches.contains("B4")
      let verified = @settle.verify_plan(bs, cs, p, r.plans[1], links~)
      println(changed && (verified is Ok(_)))
    }
    _ => println("review")
  }
}
```

预期输出 `true`。一般应先检查第一份方案对应的 `stability[i]`。对 `variable` 组可以指定组内任一批次。即使一条边已确认，组内其他成员仍可能变化。对 `forced` 组无法构造反例。看到 `unknown` 时保留待复核状态，记录 `steps` 和 `audit_steps`，再决定是否提高预算。若主搜索返回 `Limit`，没有方案可供索引。

<a id="review"></a>

## 5. 四种方案下，先查哪张回单？

本例使用 v0.6.0 的 `review_pairs`。在 `cmd/check/moon.pkg` 中只导入核心库 `@settle`。三笔等额结算中，模拟回单已排除 B01 → C01，剩下四种完整方案。下面从排序后的候选中选两项比较。

```mbt
fn main {
  let bs : Array[@settle.Batch] = ["B01", "B02", "B03"].map(id => {
    id, account: "shop", currency: "CNY", day: 1, gross: 5000L, refund: 0L, fee: 0L,
  })
  let cs : Array[@settle.Credit] = ["C01", "C02", "C03"].map(id => {
    id, account: "shop", currency: "CNY", day: 1, amount: 5000L,
  })
  let p : @settle.Policy = { window: 0, max_parts: 1, budget: 5000 }
  let links : Array[@settle.Link] = [{ batch: "B01", credit: "C01", required: false }]
  match @settle.review_pairs(bs, cs, p, links~) {
    Err(msg) => println(msg)
    Ok(review) => {
      for c in review.choices {
        if c.credit == "C02" && (c.batch == "B01" || c.batch == "B02") {
          println("\{c.batch}/\{c.credit} \{c.confirmed}/\{c.excluded}")
        }
      }
    }
  }
}
```

输出中，斜线两侧分别是回单确认、排除该配对后剩下的方案数。

```text
B01/C02 2/2
B02/C02 1/3
```

先查 B01 → C02，任一答案都只剩两种方案。先查 B02 → C02，最坏还剩三种。排序只优化下一步，配对仍需回单证实。只适用于 `max_parts = 1` 且每侧最多 16 条的请求。

Each row shows the remaining plan counts if a receipt confirms or rules out the pair. The ranking minimizes the worst case for one check. Only record an answer supported by independent evidence.

## 错误分流

`read_request` 和 `reconcile_json` 返回顶层 `error` 时，输入未通过校验。读取同级 `code` 做分流。重复凭证和已失效的关联编号属于 `invalid_links`，重复流水编号、币种不合规和非正净额属于 `invalid_rows`。兼容旧输出时，若没有 `code`，保留人工复核入口，避免依赖错误文案做路由。已通过校验但没有可行方案的请求会返回报告，请检查各分区的 `status` 和 `diagnosis.code`。

## 接入时常见的三个误判

| 观察 | 建议处理 |
| --- | --- |
| 全账本合计相等，两个账户仍有差额 | 逐分区检查 `delta`，其值为入账减净额。金额字符串应使用精确整数运算，避免大额汇总丢失一分。 |
| 日期诊断中 `min_window` 是数字或 `null` | 数字仅表示必要下界。超过 365 天不能直接用作新策略。提前入账应回查日期来源。 |
| 核验某个方案成功 | 这只证明该方案满足输入和约束。先检查 `status`，再决定能否直接使用该结果。 |
