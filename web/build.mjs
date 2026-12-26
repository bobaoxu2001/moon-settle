// Run from the module root. No bundler, CDN, or runtime dependency.
import {execFileSync} from 'node:child_process';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {strict as assert} from 'node:assert';
import {runInNewContext} from 'node:vm';

execFileSync('moon', ['build', 'bridge', '--target', 'js', '--release'], {stdio:'inherit'});
const code = readFileSync('_build/js/release/build/bridge/bridge.js', 'utf8');
const template = readFileSync('web/index.html', 'utf8');
const marker = '/*__MOONBIT_BUNDLE__*/';
assert.equal(template.split(marker).length, 2);
assert.doesNotMatch(code, /<\/script|\brequire\s*\(/i);
const bundle = 'const {settle, readRequest, readCsv, illustrate, pairCounts} = (() => { const exports = {};\n' + code + '\nreturn exports; })();';
const {settle, readRequest, readCsv, illustrate, pairCounts} = runInNewContext(bundle + '\n({settle, readRequest, readCsv, illustrate, pairCounts})', {}, {timeout: 5000});
const input = {
  batches: [{id:'S1', account:'shop', currency:'USD', day:0, gross:'100', fee:'1', refund:'9'}],
  credits: ['60','30'].map((amount,i) => ({id:'C'+i, account:'shop', currency:'USD', day:1, amount})),
  window: 2, max_parts: 2, budget: 1000
};
const result = JSON.parse(settle(JSON.stringify(input))).reports[0];
assert.equal(result.status, 'unique');
assert.equal(result.plans[0][0].amount, '90');
assert.deepEqual(result.plans[0][0].credits, ['C0','C1']);
assert.ok(JSON.parse(settle('{}')).error);
// Recompute a forged evidence bundle and exercise both file import paths.
const forged = JSON.stringify({input,output:{reports:[{status:'impossible'}]}});
assert.deepEqual(JSON.parse(readRequest(forged)), input);
assert.deepEqual(JSON.parse(settle(readRequest(forged))).reports[0], result);
assert.ok(JSON.parse(readRequest(forged.replace('"day":0','"day":7,"day":0'))).error);
const fixture = name => readFileSync('examples/' + name, 'utf8');
const ledger = JSON.parse(fixture('greedy-trap.json'));
const rawCsv = readCsv(fixture('batches.csv'), fixture('credits.csv'), 3, 2, 50000);
assert.deepEqual(JSON.parse(rawCsv), ledger);
const trap = JSON.parse(settle(rawCsv)).reports[0];
assert.equal(trap.status, 'unique');
assert.deepEqual(trap.plans[0].find(g=>g.batches.includes('B01')).credits, ['C02','C03']);
assert.equal(JSON.parse(settle(JSON.stringify({...ledger,max_parts:1}))).reports[0].status,'impossible');
assert.match(JSON.parse(readCsv(fixture('credits.csv'), fixture('batches.csv'),3,2,50000)).error,/line 1/);
const partial = fixture('partial.json');
const [base] = JSON.parse(settle(partial)).reports;
const counts = JSON.parse(pairCounts(partial));
assert.equal(counts.total, '6');
assert.deepEqual(counts.by_pair[2], ['2','2','2','0']);
assert.deepEqual(counts.by_pair[3], ['0','0','0','6']);
assert.match(JSON.parse(pairCounts(fixture('greedy-trap.json'))).error,/max_parts/);
assert.deepEqual(base.stability, ['variable','variable','variable','forced']);
assert.deepEqual(base.plans[0][2], base.plans[1][2]);
const [target] = JSON.parse(illustrate(partial,'B03')).reports;
assert.deepEqual(target.plans[0],base.plans[0]);
assert.ok(target.diagnosis.batches.includes('B03'));
assert.deepEqual(target.plans[1].find(g => g.batches.includes('B03')).credits,['C02']);
const reviewed = JSON.parse(fixture('reviewed.json'));
const reopened = readRequest(JSON.stringify({input:reviewed,output:{reports:[base]}}));
assert.deepEqual(JSON.parse(reopened), reviewed);
assert.equal(JSON.parse(settle(reopened)).reports[0].status,'unique');
mkdirSync('dist', {recursive:true});
const license = readFileSync('LICENSE', 'utf8');
const notice = '<!-- MoonBit core, Copyright 2025 International Digital Economy Academy.\n' + license + '\n-->';
writeFileSync('dist/moon-settle.html', template.replace(marker, () => bundle) + '\n' + notice);
console.log('Verified engine and wrote dist/moon-settle.html');
// The hosted trial accepts only a fixed synthetic ledger. A link carries
// no data from the offline editor, and the site contains no file picker.
const trial = readFileSync('web/trial.html','utf8');
const sample = '/*__SYNTHETIC_LEDGER__*/';
assert.equal(trial.split(marker).length, 2);
assert.equal(trial.split(sample).length, 2);
assert.doesNotMatch(trial, /<input|<form|<iframe|\bfetch\s*\(|localStorage|XMLHttpRequest|sendBeacon/i);
assert.doesNotMatch(partial, /<\/script/i);
mkdirSync('dist/site',{recursive:true});
writeFileSync('dist/site/index.html',trial.replace(marker,()=>bundle).replace(sample,()=>partial.trim())+'\n'+notice);
writeFileSync('dist/site/.nojekyll','');
console.log('Wrote the synthetic-only trial to dist/site/index.html');
