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
const bundle = 'const {settle, readRequest} = (() => { const exports = {};\n' + code + '\nreturn exports; })();';
const settle = runInNewContext(bundle + '\nsettle', {}, {timeout: 5000});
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
mkdirSync('dist', {recursive:true});
const license = readFileSync('LICENSE', 'utf8');
const notice = '<!-- MoonBit core, Copyright 2025 International Digital Economy Academy.\n' + license + '\n-->';
writeFileSync('dist/moon-settle.html', template.replace(marker, () => bundle) + '\n' + notice);
console.log('Verified engine and wrote dist/moon-settle.html');
