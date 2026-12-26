// Local-only review queue. Categories describe form answers, never verified people.
import { readFileSync } from 'node:fs';

const automated = '自动化';
const selfReport = '本人自述待人工核对';
const other = '其他待核对';
const forms = [
  {
    type: 'trial', mode: '操作方式 · How was this tested?',
    auto: '自动化复现 · Automation only',
    claims: ['本人操作 · I tried it myself', '本人使用辅助工具 · I used assistance'],
    required: ['入口 · Surface', '进展 · Outcome', '最值得改进的一步 · What would you change?'],
    optional: '可选 · Version and browser',
  },
  {
    type: 'integration', mode: '验证方式 · Verification',
    auto: '自动化测试 · Automated check',
    claims: ['本人实际接入 · Hands-on integration'],
    required: ['组件 · Component', '版本及运行目标 · Version and target',
      '最小复现 · Minimal steps', '预期与实际 · Expected and observed'],
  },
];

function classify(body) {
  const unknown = {type: 'other', category: other};
  if (typeof body !== 'string') return unknown;
  const [prefix, ...blocks] = body.replaceAll('\r\n', '\n').split(/^### /m);
  if (prefix.trim() || !blocks.length) return unknown;
  const fields = blocks.map(block => {
    const [name, ...lines] = block.split('\n');
    return [name.trim(), lines.join('\n').trim()];
  });
  const form = forms.find(f => f.mode === fields[0][0]);
  if (!form) return unknown;
  const {type, mode, auto, claims, required, optional} = form;
  const names = [mode, ...required];
  if (optional && fields.at(-1)[0] === optional) fields.pop();
  if (fields.length !== names.length || fields.some(([name, value], i) =>
    name !== names[i] || !value || value === '_No response_')) return {type, category: other};
  const answer = fields[0][1];
  return {type, category: answer === auto ? automated : claims.includes(answer) ? selfReport : other};
}

function triage(pages) {
  if (!Array.isArray(pages) || !pages.every(Array.isArray)) throw new Error();
  const issues = [], accounts = new Set(), numbers = new Set();
  const counts = {[automated]: 0, [selfReport]: 0, [other]: 0};
  for (const page of pages) for (const row of page) {
    if (!row || typeof row !== 'object' || 'pull_request' in row) continue;
    const {number, user} = row;
    if (!Number.isSafeInteger(number) || number < 1 || numbers.has(number) ||
        user?.type !== 'User' || !Number.isSafeInteger(user.id) || user.id < 1 ||
        typeof user.login !== 'string' || !/^[a-z\d][a-z\d-]*$/i.test(user.login) ||
        user.login.toLowerCase() === 'bobaoxu2001' || row.author_association === 'OWNER') continue;
    numbers.add(number);
    accounts.add(user.id);
    const item = classify(row.body);
    issues.push({number, ...item});
    counts[item.category]++;
  }
  return {issues, counts: {...counts, uniqueAccounts: accounts.size}};
}

try {
  console.log(JSON.stringify(triage(JSON.parse(readFileSync(0, 'utf8')))));
} catch {
  // JSON parser diagnostics can quote private input. Never forward them.
  console.error('Expected paginated issue arrays on stdin.');
  process.exitCode = 2;
}
