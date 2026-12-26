// Synthetic stdin only. Exercise the actual CLI and check its complete output.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('triage.mjs', import.meta.url));
const run = input => spawnSync(process.execPath, [script], {input, encoding: 'utf8'});
const issue = (number, body, id = number) => ({
  number, body, title: 'private-title', user: {id, type: 'User', login: 'private-' + id},
});
const trial = `### 操作方式 · How was this tested?

本人操作 · I tried it myself

### 入口 · Surface

命令行 · CLI

### 进展 · Outcome

中途停止 · Stopped partway

### 最值得改进的一步 · What would you change?

private-observation

### 可选 · Version and browser

_No response_`;
const integration = `### 验证方式 · Verification

本人实际接入 · Hands-on integration

### 组件 · Component

MoonBit API

### 版本及运行目标 · Version and target

private-version

### 最小复现 · Minimal steps

private-command

### 预期与实际 · Expected and observed

private-details`;
const mode = (text, value) => text.replace(/本人[^\n]+/, value);
const self = '本人自述待人工核对', auto = '自动化', other = '其他待核对';
const input = [
  [issue(1, trial), issue(2, integration, 1), issue(3, mode(trial, '自动化复现 · Automation only')),
   issue(4, mode(integration, '自动化测试 · Automated check')), issue(5, null)],
  [issue(1, trial), issue(6, mode(trial, '本人使用辅助工具 · I used assistance').replaceAll('\n', '\r\n'), 1),
   issue(7, mode(integration, '仅试跑示例 · Example only')),
   issue(8, mode(integration, '文档走查 · Documentation review')),
   issue(9, trial + '\n### 操作方式 · How was this tested?\n本人操作 · I tried it myself'),
   issue(10, '### 操作方式 · How was this tested?\n本人操作 · I tried it myself'),
   issue(11, mode(trial, 'unexpected-answer')),
   {...issue(12, trial), pull_request: {}}, {...issue(13, trial), author_association: 'OWNER'},
   {...issue(14, trial), user: {id: 14, login: 'Bobaoxu2001', type: 'User'}},
   {...issue(15, trial), user: {id: 15, login: 'robot', type: 'Bot'}},
   {...issue(16, trial), user: {id: 16, login: 'robot[bot]', type: 'User'}},
   {...issue(17, trial), user: null}, issue('private-number', trial), null, false],
];
// Detect label drift in these two templates before it hides incoming reports.
for (const [template, sample] of [['trial',trial], ['integration',integration]]) {
  const source = readFileSync(new URL('../../.github/ISSUE_TEMPLATE/' + template + '.yml',
    import.meta.url), 'utf8');
  const labels = Array.from(source.matchAll(/^ +label: "(.+)"$/gm), m => m[1]);
  assert.deepEqual(labels, Array.from(sample.matchAll(/^### (.+)$/gm), m => m[1]));
  const choices = source.split('options:')[1].split('validations:')[0];
  const declared = Array.from(choices.matchAll(/^ +- "(.+)"$/gm), m => m[1]);
  assert.ok(declared.length >= 3);
  for (const answer of declared)
    assert.ok(input.flat().some(row => row?.body?.includes(answer)), answer);
}
const result = run(JSON.stringify(input));
assert.equal(result.status, 0);
assert.equal(result.stderr, '');
assert.deepEqual(JSON.parse(result.stdout), {
  issues: [[1,'trial',self], [2,'integration',self], [3,'trial',auto], [4,'integration',auto],
    [5,'other',other], [6,'trial',self], [7,'integration',other], [8,'integration',other],
    [9,'trial',other], [10,'trial',other], [11,'trial',other]]
    .map(([number, type, category]) => ({number, type, category})),
  counts: {[auto]: 2, [self]: 3, [other]: 6, uniqueAccounts: 9},
});
for (const raw of ['private-invalid-json', '["private-shape"]', '{"body":"private"}']) {
  const failed = run(raw);
  assert.equal(failed.status, 2);
  assert.equal(failed.stdout, '');
  assert.doesNotMatch(failed.stderr, /private/);
}
assert.equal(JSON.parse(run('[[]]').stdout).counts.uniqueAccounts, 0);
console.log('Synthetic issue triage checks passed.');
