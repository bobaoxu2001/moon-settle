// Scripted developer trials. Each trial has fresh fixtures and its own observations.
// Only the external consumer build is shared. No network access is needed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = path => readFileSync(path, 'utf8');
const runTool = (cmd, args, cwd) => execFileSync(cmd, args, {
  cwd, encoding: 'utf8', timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'],
  env: {...process.env, PATH: process.env.PATH + delimiter + join(homedir(), '.moon', 'bin')},
}).trim();

function build(tmp) {
  const pack = join(tmp, 'pack');
  runTool('moon', ['package', '--frozen', '--target-dir', pack], root);
  const archives = readdirSync(join(pack, 'publish')).filter(n => n.endsWith('.zip'));
  assert.equal(archives.length, 1, 'Expected one module archive');
  const pkg = join(tmp, 'pkg');
  runTool('unzip', ['-q', join(pack, 'publish', archives[0]), '-d', pkg], tmp);
  const version = read(join(pkg, 'moon.mod')).match(/^version\s*=\s*"([^"]+)"/m)[1];
  const dev = join(tmp, 'dev');
  for (const dir of ['api', 'docs']) mkdirSync(join(dev, dir), {recursive: true});
  writeFileSync(join(tmp, 'moon.work'), 'members = ["pkg", "dev"]\n');
  writeFileSync(join(dev, 'moon.mod'), `name = "trial/consumer"
import { "bobaoxu2001/moon-settle@${version}", }
`);
  const core = '"bobaoxu2001/moon-settle" @settle';
  writeFileSync(join(dev, 'api/moon.pkg'), `import {
  ${core}, "bobaoxu2001/moon-settle/csv" @csv, "moonbitlang/core/json",
}
pkgtype(kind: "foreign_library")
options(link: {"js": {"format": "cjs"}})
`);
  writeFileSync(join(dev, 'api/consumer.mbt'), read(new URL('consumer.template', import.meta.url)));
  writeFileSync(join(dev, 'docs/moon.pkg'), `import { ${core}, }
pkgtype(kind: "executable")
`);
  const source = read(join(pkg, 'README.md')).match(/^`{3}mbt\r?\n([\s\S]+?)^`{3}/m);
  assert(source, 'Packaged README has no MoonBit example');
  writeFileSync(join(dev, 'docs/main.mbt'), source[1]);
  runTool('moon', ['build', 'api', 'docs', '--target', 'js', '--release', '--frozen', '--deny-warn'], dev);
  const out = join(tmp, '_build/js/release/build/trial/consumer');
  return {
    api: createRequire(import.meta.url)(join(out, 'api/api.js')),
    docs: () => runTool(process.execPath, [join(out, 'docs/docs.js')], tmp),
    example: name => read(join(pkg, 'examples', name)),
  };
}

const policy = {window: 3, max_parts: 3, budget: 50000};
const link = (batch, credit, required) => ({batch, credit, required});
function ledger(a = [10], b = a) {
  const row = {account: 'shop', currency: 'USD', day: 1};
  return {...policy,
    batches: a.map((v, i) => ({...row, id: 'B'+i, gross: String(v), refund: '0', fee: '0'})),
    credits: b.map((v, i) => ({...row, id: 'C'+i, amount: String(v)})),
  };
}
function describe(value) {
  if (value.error) return 'rejected ' + value.error;
  if (value.reports) return value.reports.map(r => {
    const detail = r.status === 'ambiguous'
      ? ['forced', 'variable', 'unknown'].map(s => [s, r.stability.filter(v => v === s).length])
          .filter(([, n]) => n).map(([s, n]) => n + ' ' + s).join(', ')
      : r.diagnosis.code === 'delta' ? 'delta ' + r.delta
      : r.status === 'unique' ? r.expected + ' units' : r.diagnosis.code;
    return `${r.account}/${r.currency} ${r.status} (${detail}, ${r.steps + r.audit_steps} steps)`;
  }).join(', ');
  if (value.batches) return `batches ${value.batches.length}, credits ${value.credits.length}`;
  return String(value);
}
function expectError(result, pattern) {
  assert.match(result.error ?? '', pattern);
  return result.error;
}
function one(result, expected) {
  assert.equal(result.reports?.length, 1, result.error || 'Expected one report');
  const [r] = result.reports;
  assert.equal(r.status, expected);
  return r;
}

function trials({api, docs, example}) {
  const results = [];
  function trial(task, execute) {
    const id = 'D' + String(results.length + 1).padStart(2, '0');
    const steps = [];
    function observe(label, request) {
      steps.push(label);
      const value = request();
      steps[steps.length - 1] += ' → ' + describe(value);
      return value;
    }
    const wire = (q, focus = '') => observe('JSON solve' + (focus ? ' for ' + focus : ''),
      () => JSON.parse(api.solve(JSON.stringify(q), focus)));
    const typed = (q, op = 'solve', plan = [], focus = '') => observe('Typed ' + op +
      (focus ? ' for ' + focus : ''), () => JSON.parse(api.typed(
        JSON.stringify({links: [], ...q, plan}), op, focus)));
    const verify = (q, plan) => typed(q, 'verify', plan);
    const restore = q => observe('Read input', () =>
      JSON.parse(api.restore(typeof q === 'string' ? q : JSON.stringify(q))));
    const csv = (a, b, p = policy) => observe('Import CSV', () =>
      JSON.parse(api.csv(a, b, p.window, p.max_parts, p.budget)));
    const fixture = name => observe('Load packaged ' + name, () => JSON.parse(example(name + '.json')));
    let finding = '';
    try {
      execute({observe, wire, typed, verify, restore, csv, fixture});
      assert(steps.length >= 2, 'Trial needs at least two observations');
    } catch (error) {
      finding = String(error.message).slice(0, 240);
      steps.push('Stopped after failure → ' + finding);
    }
    results.push({id, task, status: finding ? 'fail' : 'pass', steps, finding});
  }

  trial('Run the packaged README and reproduce its net amount', ({observe, typed}) => {
    assert.equal(observe('Execute README example', docs), 'true');
    const q = ledger([10000], [7000, 2470]);
    Object.assign(q.batches[0], {refund: '500', fee: '30'});
    const net = typed(q, 'net');
    assert.equal(net, '9470');
    assert.equal(one(typed(q), 'unique').expected, net);
  });
  trial('Compare typed and JSON solutions on the documented greedy trap', ({fixture, typed, wire}) => {
    const q = fixture('greedy-trap');
    const r = one(wire(q), 'unique');
    assert.equal(r.plans[0].length, 2);
    assert.deepEqual(one(typed(q), 'unique'), r);
  });
  trial('Reproduce the packaged JSON ledger from both CSV templates', ({fixture, csv, typed, verify}) => {
    const expected = fixture('greedy-trap');
    const q = csv(example('batches.csv'), example('credits.csv'), expected);
    assert.deepEqual(q, expected);
    assert.equal(verify(q, one(typed(q), 'unique').plans[0]), true);
  });

  const left = 'id,account,currency,day,gross,refund,fee';
  const right = 'id,account,currency,day,amount';
  trial('Preserve quoted Unicode keys from a spreadsheet export', ({csv, wire}) => {
    const q = csv('\ufeff'+left+'\r\n"甲,1","店""铺",CNY,001,12,1,1\r\n',
      right+'\n乙,"店""铺",CNY,4,10');
    assert.equal(q.batches[0].day, 1);
    const r = one(wire(q), 'unique');
    assert.equal(r.account, '店"铺');
    assert.deepEqual(r.plans[0][0].batches, ['甲,1']);
  });
  trial('Repair only the duplicate bank row identified by CSV diagnostics', ({csv, typed}) => {
    const a = left+'\nB,S,USD,0,12,0,0';
    const rows = [right, 'C,S,USD,0,6', 'C,S,USD,0,6'];
    const msg = expectError(csv(a, rows.join('\n')), /credits: line 3.*duplicate/);
    const index = Number(msg.match(/line (\d+)/)[1]) - 1;
    rows[index] = rows[index].replace(/^C,/, 'D,');
    const q = csv(a, rows.join('\n'));
    assert.equal(one(typed(q), 'unique').plans[0][0].credits.length, 2);
  });
  trial('Recover an empty bank export using the outstanding amount', ({csv, wire}) => {
    const a = left+'\nB,S,USD,0,17,2,1';
    const missing = one(wire(csv(a, right)), 'impossible');
    assert.equal(missing.diagnosis.code, 'delta');
    const q = csv(a, right+'\nC,S,USD,0,' + (-BigInt(missing.delta)));
    one(wire(q), 'unique');
  });
  trial('Correct CSV column ordering from the shipped template', ({csv, wire}) => {
    const file = example('batches.csv');
    const wrong = file.replace('gross,refund,fee', 'gross,fee,refund');
    const bank = example('credits.csv');
    expectError(csv(wrong, bank), /batches: line 1/);
    one(wire(csv(file, bank)), 'unique');
  });

  trial('Migrate numeric money fields to canonical decimal strings', ({restore, wire}) => {
    const q = ledger();
    q.credits[0].amount = 10;
    expectError(restore(q), /amount/);
    q.credits[0].amount = String(q.credits[0].amount);
    one(wire(restore(q)), 'unique');
  });
  trial('Recover from duplicate JSON keys without accepting last-write wins', ({restore, typed}) => {
    const raw = JSON.stringify(ledger());
    expectError(restore('{"budget":1,' + raw.slice(1)), /duplicate/);
    assert.equal(typed(restore(raw), 'validate'), true);
  });
  trial('Split an oversized import at the documented 256-row boundary', ({typed, wire}) => {
    const q = ledger(Array(128).fill(2), Array(129).fill(2));
    expectError(typed(q, 'validate'), /256/);
    const pending = q.credits.pop();
    assert.equal(typed(q, 'validate'), true);
    assert.equal(one(wire(q), 'ambiguous').plans[0].length, 128);
    const next = one(wire({...q, batches: [], credits: [pending]}), 'impossible');
    assert.equal(next.delta, pending.amount);
  });
  trial('Repair a refund that leaves a nonpositive payout', ({typed}) => {
    const q = ledger([14], [10]);
    q.batches[0].refund = '14';
    expectError(typed(q, 'net'), /non-positive/);
    q.batches[0].refund = '4';
    const amount = typed(q, 'net');
    assert.equal(one(typed(q), 'unique').received, amount);
  });
  trial('Preserve a one-unit discrepancy above the JS safe integer range', ({wire, verify}) => {
    const q = ledger(Array(3).fill('4000000000000001'));
    q.credits[0].amount = '4000000000000000';
    const diff = one(wire(q), 'impossible');
    assert.equal(diff.delta, '-1');
    q.credits[0].amount = String(BigInt(q.credits[0].amount) - BigInt(diff.delta));
    const r = one(wire(q), 'ambiguous');
    assert.equal(r.expected, '12000000000000003');
    assert.equal(verify(q, r.plans[0]), true);
  });

  trial('Retry a delayed deposit at the reported minimum window', ({wire}) => {
    const q = ledger();
    q.credits[0].day = 7;
    const d = one(wire(q), 'impossible').diagnosis;
    assert.equal(d.min_window, 6);
    q.window = d.min_window;
    one(wire(q), 'unique');
  });
  trial('Distinguish an early credit from a late posting', ({typed}) => {
    const q = ledger();
    q.batches[0].day = 9;
    const d = one(typed(q), 'impossible').diagnosis;
    assert.equal(d.code, 'window');
    assert.equal(d.min_window, null);
    q.credits.find(c => c.id === d.credits[0]).day = q.batches[0].day;
    one(typed(q), 'unique');
  });
  trial('Raise the split cap until six equal lots fit one batch', ({typed, verify}) => {
    const q = ledger([12], Array(6).fill(2));
    const d = one(typed(q), 'impossible').diagnosis;
    assert.equal(d.code, 'amount');
    q.max_parts = q.credits.length;
    assert.equal(verify(q, one(typed(q), 'unique').plans[0]), true);
  });
  trial('Retry a search cutoff without consuming a partial plan', ({fixture, wire}) => {
    const q = fixture('greedy-trap');
    q.budget = 1;
    const cut = one(wire(q), 'limit');
    assert.deepEqual(cut.plans, []);
    assert.equal(cut.steps, q.budget);
    q.budget = 50000;
    one(wire(q), 'unique');
  });
  trial('Separate the search budget from optional stability work', ({wire}) => {
    const q = ledger([3,1,2,3], [1,2,3,3]);
    const full = one(wire(q), 'ambiguous');
    assert(full.audit_steps > 0, 'Fixture no longer exercises the stability audit');
    const cut = one(wire({...q, budget: full.steps}), 'ambiguous');
    assert(cut.stability.includes('unknown'), 'Expected an unfinished audit');
    const retry = one(wire({...q, budget: cut.steps + full.audit_steps}), 'ambiguous');
    assert.deepEqual(retry.stability, full.stability);
    assert.deepEqual(retry.plans, cut.plans);
  });

  trial('Reject a forged amount and check the original witness', ({typed, verify}) => {
    const q = ledger([12], [5, 7]);
    const [plan] = one(typed(q), 'unique').plans;
    const forged = structuredClone(plan);
    forged[0].amount = String(BigInt(plan[0].amount) + 1n);
    expectError(verify(q, forged), /claimed/);
    assert.equal(verify(q, plan), true);
  });
  trial('Join account-level plans before whole-ledger verification', ({typed, verify}) => {
    const q = ledger([3, 4]);
    q.batches[1].account = q.credits[1].account = 'branch';
    const {reports} = typed(q);
    assert.equal(reports.length, 2);
    expectError(verify(q, reports[0].plans[0]), /unassigned/);
    assert.equal(verify(q, reports.flatMap(r => r.plans[0])), true);
  });
  trial('Detect offsetting account discrepancies in a balanced ledger', ({wire}) => {
    const q = ledger([4, 7], [7, 4]);
    q.batches[1].account = q.credits[1].account = 'branch';
    const {reports} = wire(q);
    assert.deepEqual(Object.fromEntries(reports.map(r => [r.account, r.delta])),
      {branch: '-3', shop: '3'});
    assert.deepEqual(wire({...q, batches: [...q.batches].reverse()}).reports, reports);
    for (const c of q.credits) c.account = q.batches.find(b => b.gross === c.amount).account;
    assert.deepEqual(wire(q).reports.map(r => r.status), ['unique', 'unique']);
  });
  trial('Replace an invalid cross-currency link with a domestic edge', ({typed, restore}) => {
    const q = ledger([8, 8]);
    q.batches[1].currency = q.credits[1].currency = 'CNY';
    q.links = [link('B0', 'C1', true)];
    expectError(restore(q), /currencies/);
    q.links[0].credit = q.credits.find(c => c.currency === q.batches[0].currency).id;
    assert.deepEqual(typed(restore(q)).reports.map(r => r.status), ['unique', 'unique']);
  });
  trial('Keep overlapping bank and processor ID namespaces distinct', ({typed, verify}) => {
    const q = ledger([6, 6]);
    q.credits.forEach((c, i) => { c.id = q.batches[i].id; });
    const [first] = one(typed(q), 'ambiguous').plans;
    q.links = [link(first[0].batches[0], first[0].credits[0], false)];
    expectError(verify(q, first), /evidence/);
    const [replacement] = one(typed(q), 'unique').plans;
    assert.equal(verify(q, replacement), true);
  });

  trial('Replay a saved review while discarding its forged output', ({fixture, restore, wire}) => {
    const q = fixture('reviewed');
    const loaded = restore({input: q, output: {reports: [{status: 'impossible'}]}});
    assert.deepEqual(loaded.links, q.links);
    assert(!('output' in loaded), 'Replay preserved untrusted output');
    one(wire(loaded), 'unique');
  });
  trial('Resolve conflicting evidence and undo the final decision', ({fixture, wire}) => {
    const q = fixture('reviewed');
    q.links.push({...q.links[0], required: false});
    expectError(wire(q), /duplicate batch-credit pair/);
    q.links.pop();
    const resolved = one(wire(q), 'unique');
    assert(resolved.stability.every(s => s === 'forced'));
    q.links.pop();
    const reopened = one(wire(q), 'ambiguous');
    assert.equal(reopened.stability.filter(s => s === 'forced').length, 2);
  });
  trial('Retain uncertainty after requiring only one edge of a split', ({typed, verify}) => {
    const q = ledger([10, 6], [4, 6, 6]);
    q.links = [link('B0', 'C0', true)];
    const r = one(typed(q), 'ambiguous');
    assert.deepEqual(r.stability, ['variable', 'variable']);
    const split = r.plans[0].find(g => g.batches.includes('B0'));
    q.links.push(link('B0', split.credits.find(c => c !== 'C0'), false));
    const [newPlan] = one(typed(q), 'unique').plans;
    assert.equal(verify(q, newPlan), true);
  });
  trial('Recover from valid but infeasible receipt constraints', ({wire, verify}) => {
    const q = ledger([5, 8]);
    q.links = [link('B0', 'C1', true)];
    const d = one(wire(q), 'impossible').diagnosis;
    assert.equal(d.code, 'evidence');
    q.links[0].required = false;
    assert.equal(verify(q, one(wire(q), 'unique').plans[0]), true);
  });

  trial('Request a counterexample for a hidden ambiguity in the README ledger', ({fixture, wire, verify}) => {
    const q = fixture('partial');
    const r = one(wire(q), 'ambiguous');
    const i = r.plans[0].findIndex((g, j) => r.stability[j] === 'variable' &&
      !r.diagnosis.batches.includes(g.batches[0]));
    assert(i >= 0, 'Missing hidden ambiguity in the documented example');
    const batch = r.plans[0][i].batches[0];
    const alt = one(wire(q, batch), 'ambiguous');
    assert.deepEqual(alt.plans[0], r.plans[0]);
    assert(alt.diagnosis.batches.includes(batch), 'Requested group stayed unchanged');
    assert.equal(verify(q, alt.plans[1]), true);
  });
  trial('Focus an equal-lot merge using a nonleading batch ID', ({typed, verify}) => {
    const q = ledger(Array(8).fill(1), Array(4).fill(2));
    q.links = [link('B0', 'C0', true)];
    const r = one(typed(q), 'ambiguous');
    const hidden = r.plans[0].find(g => !r.diagnosis.credits.includes(g.credits[0]));
    assert(hidden, 'Expected an unaffected merge');
    const focus = hidden.batches.at(-1);
    const alt = one(typed(q, 'solve', [], focus), 'ambiguous');
    assert(alt.diagnosis.batches.includes(focus), 'Focused merge did not change');
    assert.equal(verify(q, alt.plans[1]), true);
  });
  trial('Refresh a stale focus after switching ledgers', ({wire, typed}) => {
    const q = ledger([2, 2]);
    expectError(wire(q, 'old-batch'), /unknown batch ID/);
    const r = one(wire(q), 'ambiguous');
    const focus = r.plans[0][0].batches[0];
    assert.deepEqual(typed(q, 'solve', [], focus), wire(q, focus));
  });
  trial('Keep the other ambiguity component intact during a targeted audit', ({wire, verify}) => {
    const q = ledger([3, 3, 11, 11, 7], [3, 3, 11, 11, 4, 3]);
    for (const rows of [q.batches, q.credits]) {
      rows.forEach((row, i) => { row.day = i < 2 ? 1 : i < 4 ? 9 : 19; });
    }
    const r = one(wire(q), 'ambiguous');
    const hidden = r.plans[0].find((g, i) => r.stability[i] === 'variable' &&
      !r.diagnosis.batches.includes(g.batches[0]));
    assert(hidden, 'Missing second variable component');
    const batch = hidden.batches[0];
    const alt = one(wire(q, batch), 'ambiguous');
    assert(alt.diagnosis.batches.includes(batch), 'Wrong component changed');
    assert(alt.diagnosis.batches.every(id => !r.diagnosis.batches.includes(id)));
    assert.deepEqual(alt.stability, r.stability);
    assert.equal(verify(q, alt.plans[1]), true);
  });
  return results;
}

export async function run() {
  const tmp = mkdtempSync(join(tmpdir(), 'settle-consumer-'));
  try {
    return trials(build(tmp));
  } finally {
    rmSync(tmp, {recursive: true, force: true});
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const rows = await run();
  console.log(JSON.stringify(rows, null, 2));
  if (rows.some(row => row.status === 'fail')) process.exitCode = 1;
}
