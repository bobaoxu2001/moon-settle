# 1,000 个规则型模拟任务与意见复测

**真人参与数为 0。** 四组规则型软件代理在本地运行。每个任务有目标、输入、当前观察和后续动作。意见来自规则，措辞会重复。任务由 AI 编程助手按产品功能和已知风险设计，有些针对已发现的不足。这项测试没有调用 1,000 个独立语言模型，结果不能用于估算真人满意度、产品使用量或市场需求。

[下载可搜索的离线报告](https://github.com/bobaoxu2001/moon-settle/releases/download/v0.5.0/feedback.html) · [试用新版计数表](https://bobaoxu2001.github.io/moon-settle/#zh/2/3/counts) · [接入指南](../../../docs/integration.md)

## 在相同任务下比较

| 入口及编号 | 组合方式 | 任务数 | v0.4.0 需额外操作 | v0.5.0 需额外操作 | 两版都顺畅 |
| --- | --- | ---: | ---: | ---: | ---: |
| [在线试用 T](trial.mjs) | 5 种导航策略 × 2 种语言 × 4 步 × 5 个目标 | 200 | 104 | 0 | 96 |
| [离线编辑 W](editor.mjs) | 10 种录入和核验方式 × 30 项任务 | 300 | 170 | 0 | 130 |
| [命令行 C](cli.mjs) | 5 种调用方式 × 50 项任务 | 250 | 126 | 0 | 124 |
| [开发接入 D](library.mjs) | 10 个开发工作流 × 25 种业务输入 | 250 | 87 | 0 | 163 |
| 合计 | | 1,000 | 487 | 0 | 513 |

两版都没有完全阻断的任务。旧版 5,303 条步骤记录，新版 5,283 条。记录粒度因任务而异，不能据此比较耗时。旧版有 275 种角色描述、1,000 个互不重复的角色与目标组合、492 种意见文本。487 项需要额外操作的任务分属 19 类，许多任务共同指向同一个问题。

- `ok` 表示这条任务满足设定目标，意见描述建议保留的表现。
- `friction` 表示出现可观察的操作障碍、需要后备步骤或缺少任务要求的信息。比如表格拒绝了错误输入，但没有聚焦出错位置。这个状态不代表结算结果错误。
- `blocked` 表示任务没有完成或核验未通过。未捕获的基础设施异常会中止运行，不能当作完成。

## 哪些观察改变了产品

| 触发任务 | 旧版观察 | 新版处理 |
| --- | --- | --- |
| T001 等 20 项总数、40 项去向 | 只展示少量示例，按图找不全可行去向 | 逐笔计数表。测试另行枚举四笔入账的 24 种排列，核对每步总数与单元格 |
| 34 项重开、10 项回退 | 丢失步骤或刚选择的图 | 分享链接仅记录固定示例的语言、步骤、方案和表格展开状态，回退保留选图 |
| W001 等 120 项字段、30 项 CSV、20 项误删 | 错误位置难找、行号提示缺中文、带凭证行难恢复 | 聚焦错误字段并关联说明，提示文件行号，支持撤销最近一次删除 |
| C002 等 40 项 JSON 行、20 项 CSV 行、12 项结构、6 项布局 | 需要从原始数据中重新排查 | 限定的原因码、字段和位置。保留错误退出码，不输出原始流水编号 |
| 20 项命令用法、12 项参数、16 项计数 | 缺少参数纠正信息，自动化需拆解文本 | 参数范围和 `--summary-json` |
| D001 等 82 项示例、5 项错误分流 | 需要拼接片段或解析英文报错 | 四份从独立调用模块编译执行的示例，顶层错误码 |

## Reproduce on a trusted checkout

Run at the v0.5.0 repository root with the v0.4.0 tag, MoonBit, Node.js 22+, npm, unzip and Git. Installation fetches test dependencies. Replay uses only synthetic local fixtures. The DOM tasks run compiled pages inside fresh jsdom realms. File selection, scrolling and download boundaries are simulated. CLI tasks launch real Node processes in temporary directories. Library tasks share a fresh external consumer build of the packaged module. No test submits an issue or visits the public trial.

```sh
npm ci --prefix bench/sim --ignore-scripts --no-audit --no-fund
node web/build.mjs
node cli/build.mjs
old=$(mktemp -d)
git archive v0.4.0 | tar -xf - -C "$old"
(cd "$old" && node web/build.mjs && node cli/build.mjs)
node bench/sim/agents/run.mjs "$old" dist/agents-040.json
node bench/sim/agents/run.mjs
node bench/sim/agents/report.mjs
```

Open `dist/feedback.html` locally. The comparison checks that task IDs, profiles and goals agree before joining. The two independent JSON files contain the raw observations. To inspect remaining issues, choose 新版待改进. The earlier [100 regression cases](../README.md) run separately and do not add to the cohort here.
