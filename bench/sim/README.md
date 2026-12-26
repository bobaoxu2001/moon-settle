# 100 项合成任务回放 · Synthetic regression suite

**参与试用的真人数为 0。** 这组测试由三个 AI 编程助手分别编写网页、命令行和开发接入脚本。每个任务都有独立的目标、输入、操作和判断条件。脚本从实际软件读取结果，部分任务会根据结果调整下一步。这里的 100 指固定的自动化任务数，不能用来估算用户数、满意度或采用率。

[中英文试用页](https://bobaoxu2001.github.io/moon-settle/) · [前后版本的逐步记录](https://github.com/bobaoxu2001/moon-settle/releases/download/v0.4.0/moon-settle-0.4.0-synthetic.json) · [修复提交](https://github.com/bobaoxu2001/moon-settle/commit/c21d82a)

| 同一套脚本 | v0.3.0 通过 | v0.4.0 通过 | v0.4.0 记录条数 |
| --- | ---: | ---: | ---: |
| [W01–W40 网页](web.mjs) | 36/40 | 40/40 | 338 |
| [C01–C30 命令行](cli.mjs) | 27/30 | 30/30 | 66 |
| [D01–D30 库接入](developer.mjs) | 29/30 | 30/30 | 94 |
| 合计 | 92/100 | 100/100 | 498 |

七项失败来自同一个接口问题。W02、W09、W10、C08、C09、C25 和 D13 发现有值的 `diagnosis.min_window` 被序列化成单元素数组。例如跨四天到账时返回 `[4]`，网页把它显示成 4，严格比较或把它再传给 API 时却会失败。修复后返回 JSON 整数，没有适用下限时返回 `null`。W26 发现导入后新增行仍显示旧的成功信息。现在编辑会清除该提示。

These are deterministic software checks. No external participants, simulated testimonials, accounts, public test traffic or user ledgers are involved. The cases include regression checks written after diagnosis. Results on this suite do not measure human usability or success on unseen ledgers.

* The web tasks load the actual offline build in 40 fresh jsdom documents. DOM events run the embedded engine. File selection, scrolling and download boundaries are simulated. Layout and human comprehension need separate review.
* CLI tasks invoke the single-file executable in scratch directories, inspect exit codes and streams, and verify that inputs stay intact. For example C09 sees a 366-day lower bound, tests the 365-day policy limit, then rechecks the journal.
* Developer tasks share one independent consumer build in a temporary MoonBit workspace. It imports the unpacked module, compiles the README example and calls public typed, JSON and CSV interfaces with fresh fixtures. D17 deliberately reduces the search budget and checks the transition to an unknown result.
* Observations count recorded steps, including actions and assertions. They have different granularity across the three suites. All tasks use synthetic data. No GitHub calls are made during replay.

## Reproduce

Use a trusted Git checkout, Node.js 22+, a MoonBit toolchain and unzip. The install step fetches pinned test dependencies. Run from the repo root.

```sh
npm ci --prefix bench/sim --ignore-scripts --no-audit --no-fund
node web/build.mjs
node cli/build.mjs
node bench/sim/run.mjs
node bench/sim/trial-test.mjs
node bench/sim/triage-test.mjs
```

The runner writes `dist/simulation.json` and exits nonzero if a task fails. The last two commands are separate tests of the bilingual demo and feedback classification. To check the eight old failures with the same scripts, use the v0.4.0 checkout with its v0.3.0 tag available.

```sh
old=$(mktemp -d)
git archive v0.3.0 | tar -xf - -C "$old"
mkdir -p "$old/bench/sim"
cp bench/sim/*.mjs bench/sim/consumer.template bench/sim/package.json "$old/bench/sim/"
ln -s "$PWD/bench/sim/node_modules" "$old/bench/sim/node_modules"
(cd "$old" && node web/build.mjs && node cli/build.mjs && node bench/sim/run.mjs)
```

## Reviewing voluntary feedback separately

[Trial feedback](https://github.com/bobaoxu2001/moon-settle/issues/new?template=trial.yml) and [integration feedback](https://github.com/bobaoxu2001/moon-settle/issues/new?template=integration.yml) open public issue forms. Use only synthetic examples. The demo sends no reports automatically. People without GitHub can reply to whoever shared the demo using its optional prompt.

```sh
gh api --paginate --slurp 'repos/bobaoxu2001/moon-settle/issues?state=all&per_page=100' | node bench/sim/triage.mjs
```

This optional maintainer command reads public issues from GitHub. The triage script prints issue numbers, categories and counts only. It skips pull requests, the owner and bot accounts, deduplicates issue numbers, and counts distinct eligible GitHub account IDs separately. A self-report still requires review. Look for the tested version, action, expected behavior and observation. Keep automation, documentation review, example runs and hands-on integrations distinct. Before crediting an improvement, reproduce it on synthetic data, link a regression test and request a retest in the original issue. Never infer people or endorsements from traffic, download counts, accounts or checks.
