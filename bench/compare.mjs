// From the repository root, with the v0.1.0 tag available:
//   node bench/compare.mjs            # validation, timing and Markdown
//   node bench/compare.mjs --check    # fast contract checks, no timing
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {cases} from './fixtures.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(import.meta.url);
const checkOnly = process.argv.includes('--check');
const warmups = 24;
const runs = 100;

// Compile snapshots in isolated directories so no local build artifacts leak
// into the measurements, and concurrent moon commands can use the checkout.
function build(parent, version) {
  const cwd = join(parent, version);
  mkdirSync(cwd);
  if (version === 'v0.1.0') {
    const input = execFileSync('git', ['archive', version], {cwd: root});
    execFileSync('tar', ['-xf', '-'], {cwd, input});
  } else {
    for (const dir of ['.', 'bridge', 'csv']) {
      mkdirSync(join(cwd, dir), {recursive: true});
      for (const filename of readdirSync(join(root, dir))) {
        if (/\.mbt$|^moon\.(mod|pkg)$/.test(filename)) {
          copyFileSync(join(root, dir, filename), join(cwd, dir, filename));
        }
      }
    }
  }
  execFileSync('moon', ['build', 'bridge', '--target', 'js', '--release'], {cwd});
  return require(join(cwd, '_build/js/release/build/bridge/bridge.js')).settle;
}

const net = b => BigInt(b.gross) - BigInt(b.fee) - BigInt(b.refund);
const amount = c => BigInt(c.amount);
const sum = values => values.reduce((a, b) => a + b, 0n);
const compatible = (b, c, w) => b.account === c.account && b.currency === c.currency
  && c.day >= b.day && c.day - b.day <= w;

// A deliberately limited, first-fit one-to-one baseline in input order.
// A fit supplies one feasible plan. Neither outcome proves uniqueness.
function greedy({batches, credits, window}) {
  const left = credits.slice();
  for (const b of batches) {
    const index = left.findIndex(c => compatible(b,c,window) && net(b) === amount(c));
    if (index === -1) return 'stuck';
    left.splice(index, 1);
  }
  return left.length ? 'stuck' : 'fit';
}

function validate({request: q, truth, name}, output) {
  assert.equal(output.reports?.length, 1, output.error || name);
  const [r] = output.reports;
  assert.equal(r.account, q.batches[0].account, name);
  assert.equal(r.currency, q.batches[0].currency, name);
  assert.ok(Number.isInteger(r.steps) && r.steps >= 0 && r.steps <= q.budget, name);
  if (r.status !== 'limit') assert.equal(r.status, truth, name);
  if (q.budget === 1) assert.equal(r.status, 'limit', name);
  assert.equal(r.plans.length, {unique: 1, ambiguous: 2, impossible: 0, limit: 0}[r.status], name);
  const expected = sum(q.batches.map(net)), received = sum(q.credits.map(amount));
  assert.equal(BigInt(r.expected), expected, name);
  assert.equal(BigInt(r.received), received, name);
  assert.equal(BigInt(r.delta), received - expected, name);
  // Rebuild every assignment with exact arithmetic and consume each ID once.
  const signatures = new Set();
  for (const plan of r.plans) {
    const batches = new Map(q.batches.map(b => [b.id, b]));
    const credits = new Map(q.credits.map(c => [c.id, c]));
    const take = rows => id => {
      const row = rows.get(id);
      assert.ok(rows.delete(id), name + ' duplicate or unknown ID ' + id);
      return row;
    };
    const edges = [];
    for (const group of plan) {
      const bs = group.batches.map(take(batches));
      const cs = group.credits.map(take(credits));
      assert.equal(Math.min(bs.length,cs.length), 1, name);
      assert.ok(Math.max(bs.length,cs.length) <= q.max_parts, name);
      assert.equal(sum(bs.map(net)), BigInt(group.amount), name);
      assert.equal(sum(cs.map(amount)), BigInt(group.amount), name);
      for (const b of bs) for (const c of cs) {
        assert.ok(compatible(b,c,q.window), name);
        edges.push(b.id + '/' + c.id);
      }
    }
    assert.equal(batches.size + credits.size, 0, name);
    signatures.add(edges.sort().join(','));
  }
  assert.equal(signatures.size, r.plans.length, name + ' duplicate witness');
  return r;
}

function measure(engines, raw, reference) {
  const times = [[],[]];
  for (let i = 0; i < warmups + runs; i++) {
    for (const index of i % 2 ? [0,1] : [1,0]) {
      const start = performance.now();
      const output = engines[index](raw);
      const elapsed = performance.now() - start;
      assert.equal(output, reference[index], 'nondeterministic output');
      if (i >= warmups) times[index].push(elapsed);
    }
  }
  return times.map(samples => {
    samples.sort((a,b) => a-b);
    const p50 = (samples[runs/2-1] + samples[runs/2]) / 2;
    const p95 = samples[Math.ceil(runs*0.95)-1];
    return [p50, p95].map(n => n.toFixed(3)).join(' / ');
  });
}

function compare(engines) {
  const counts = [0, 0];
  const results = cases.map(item => {
    const raw = JSON.stringify(item.request);
    const outputs = engines.map(run => run(raw));
    const reports = outputs.map(s => validate(item, JSON.parse(s)));
    // In CI, a newly exhausted budget on a regular case is a regression.
    // The timing mode still reports abstentions for exploratory comparisons.
    if (checkOnly && item.request.budget > 1) {
      assert.equal(reports[1].status, item.truth, item.name + ' exceeded its budget');
    }
    const timings = checkOnly ? [] : measure(engines, raw, outputs);
    reports.forEach((r, i) => { if (r.status !== 'limit') counts[i]++; });
    const {batches, credits, budget} = item.request;
    return [item.name, batches.length + credits.length, budget, item.truth,
      greedy(item.request), ...reports.map(r => r.status + ' / ' + r.steps), ...timings];
  });
  const headers = ['Ledger','Rows','Budget','Truth','First fit','v0.1.0 result / steps','Working tree result / steps'];
  if (!checkOnly) headers.push('v0.1.0 ms','Working tree ms');
  const row = cells => console.log('| ' + cells.join(' | ') + ' |');
  console.log('# Reconciliation comparison\n');
  console.log([process.version, process.platform, process.arch, execFileSync('moon', ['version'], {encoding:'utf8'}).split(' ').slice(0,2).join(' ')].join(' · '));
  if (!checkOnly) console.log('\nMedian / p95 across ' + runs + ' calls after ' + warmups + ' warmups per case and engine. Each call includes decoding and encoding.');
  console.log('\nAll fixtures are synthetic. A limit is an abstention. Steps count search operations. ' +
    'Compare timings only when both engines reach the same decision. ' +
    'First fit tries equal-value pairs in input order and cannot certify uniqueness.\n');
  row(headers);
  row(headers.map(() => '---'));
  results.forEach(row);
  console.log('\nDecisive results out of ' + cases.length + ' fixtures — v0.1.0 ' + counts[0] + ', working tree ' + counts[1] + '. All decisive classifications and returned witnesses passed independent checks.');
}

const tmp = mkdtempSync(join(tmpdir(), 'settle-bench-'));
try {
  compare([build(tmp, 'v0.1.0'), build(tmp, 'current')]);
} finally {
  rmSync(tmp, {recursive:true, force:true});
}
