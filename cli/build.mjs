// Build a single offline artifact from the same MoonBit bridge used by the lab.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {Script} from 'node:vm';
import {fileURLToPath} from 'node:url';

const root = new URL('../', import.meta.url);
const read = name => readFileSync(new URL(name, root), 'utf8');
execFileSync('moon', ['build', 'bridge', '--target', 'js', '--release'],
  {cwd: fileURLToPath(root), stdio: 'inherit'});
const engine = read('_build/js/release/build/bridge/bridge.js');
assert.ok(!/\brequire\s*\(|\bimport\s*\(|\bfetch\s*\(/.test(engine),
  'The generated bridge must be self-contained');
for (const name of ['readRequest', 'readCsv', 'settle', 'illustrate', 'reviewPairs']) {
  assert.ok(engine.includes('exports.' + name + ' ='), 'Missing bridge export ' + name);
}
const template = read('cli/main.cjs.in');
const marker = '/*__BRIDGE__*/';
assert.equal(template.split(marker).length, 2);
const license = read('LICENSE').split('\n').map(line => '// ' + line).join('\n');
const artifact = template.replace(marker, () => engine)
  + '\n// MoonBit core, Copyright 2025 International Digital Economy Academy.\n'
  + license + '\n';
new Script(artifact); // Check syntax without evaluating against the builder's stdin.
mkdirSync(new URL('dist/', root), {recursive:true});
writeFileSync(new URL('dist/moon-settle.cjs', root), artifact);
console.log('Wrote dist/moon-settle.cjs');
