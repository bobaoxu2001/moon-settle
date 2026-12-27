// Exercise the built lab with synthetic local data. No remote resources or live accounts.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM, VirtualConsole} from 'jsdom';

const errors = [];
const logs = new VirtualConsole();
logs.on('jsdomError', error => errors.push(error.message));
const dom = new JSDOM(readFileSync('dist/moon-settle.html','utf8'), {
  runScripts:'dangerously', virtualConsole:logs,
  beforeParse(w) {
    Object.assign(w,{TextDecoder,TextEncoder});
    w.HTMLElement.prototype.scrollIntoView = () => {};
    w.fetch = w.navigator.sendBeacon = w.XMLHttpRequest.prototype.open =
      () => {throw new Error('Unexpected network request')};
  }
});
const d = dom.window.document;
const el = id => d.getElementById(id);
const box = () => d.querySelector('.next-check');
const preview = panel => Array.from(panel.querySelectorAll('dd'),n=>n.textContent);
const selected = () => [el('proof-batch').value, el('proof-credit').value];
const bundle = () => JSON.parse(el('json').textContent);
function edit(field, value) {
  field.value = value;
  for (const event of ['input','change'])
    field.dispatchEvent(new dom.window.Event(event,{bubbles:true}));
}
async function load(q) {
  const file = el('file');
  Object.defineProperty(file,'files',{value:[new File([JSON.stringify(q)],'synthetic.json')],configurable:true});
  await file.onchange({target:file});
  assert.equal(el('feedback').classList.contains('error'),false);
  assert.deepEqual(errors,[]);
}

Array.from(d.querySelectorAll('.examples button')).find(b=>b.textContent==='部分确定').click();
assert.deepEqual(errors,[]);
const original = bundle();
const first = box();
assert.equal(first.querySelector('select').length,9); // fixed B04 and impossible pairs excluded
assert.deepEqual(preview(first),['剩 2 种','剩 4 种']);
assert.match(first.textContent,/不添加规则/);
assert.match(first.textContent,/不代表概率/);
assert.ok(first.querySelector('select').getAttribute('aria-label'));
const transfer = first.querySelector('button');
assert.equal(transfer.getAttribute('aria-controls'),'proof');
el('proof').open = false;
transfer.focus();
assert.equal(d.activeElement,transfer);
transfer.click();
assert.equal(d.activeElement,el('proof-batch'));
assert.equal(el('proof').open,true);
assert.deepEqual(selected(),['B01','C01']);
assert.deepEqual(bundle(),original);
assert.equal(el('proof-undo').disabled,true);
assert.equal(el('proof-list').childElementCount,0);

// Exclusion leaves four feasible plans. Check a 2/2 split against a 1/3 split.
el('exclude-link').click();
const fixture = JSON.parse(readFileSync('examples/review-choice.json','utf8'));
assert.deepEqual(bundle().input,fixture);
assert.deepEqual(preview(box()),['剩 2 种','剩 2 种']);
assert.match(box().querySelector('.relation').textContent,/B01 → C02/);
const chooser = box().querySelector('select');
const other = Array.from(chooser.options).find(o=>o.textContent.includes('B02 → C02'));
const afterExclusion = bundle();
edit(chooser,other.value);
assert.deepEqual(preview(box()),['剩 1 种','剩 3 种']);
assert.match(box().querySelector('[role=status]').textContent,/最多剩 3 种.*最多剩 2 种/);
box().querySelector('button').click();
assert.deepEqual(selected(),['B02','C02']);
assert.deepEqual(bundle(),afterExclusion);
transfer.click(); // Detached before the rule change
assert.deepEqual(selected(),['B02','C02']);
el('require-link').click();
assert.equal(bundle().output.reports[0].status,'unique');
assert.equal(box(),null);
assert.match(d.querySelector('.counts summary').textContent,/全部 1 种/);
el('proof-undo').click();
assert.deepEqual(bundle(),afterExclusion);
assert.deepEqual(preview(box()),['剩 2 种','剩 2 种']);

// Editing invalidates the old preview. Never suggest a pair for a cutoff or split/merge run.
const stale = box().querySelector('button');
edit(el('budget'),'1');
assert.equal(box(),null);
stale.click();
assert.deepEqual(selected(),['','']);
el('run').click();
assert.equal(bundle().output.reports[0].status,'limit');
assert.equal(box(),null);
await load({...original.input,max_parts:2});
assert.equal(box(),null);
assert.ok(d.querySelector('.report .jump'));
Array.from(d.querySelectorAll('.examples button')).find(b=>b.textContent==='回单优先级').click();
assert.deepEqual(bundle(),afterExclusion);
assert.equal(el('proof-undo').disabled,true);
assert.deepEqual(preview(box()),['剩 2 种','剩 2 种']);

// Links, counts and preselection must stay inside each account/currency partition.
const q = structuredClone(original.input);
for (const kind of ['batches','credits']) {
  const rows = q[kind].slice(0,2);
  q[kind].push(...rows.map(r=>({...r,id:'Z'+r.id,currency:'USD'})),
    ...rows.map(r=>({...r,id:'W'+r.id,account:'Other'})));
}
q.links = [{batch:'B01',credit:'C01',required:false},{batch:'WB01',credit:'WC01',required:true}];
await load(q);
const report = prefix => Array.from(d.querySelectorAll('.report'))
  .find(r=>r.querySelector('.counts th[scope=row]').textContent.startsWith(prefix));
assert.deepEqual(preview(report('B').querySelector('.next-check')),['剩 2 种','剩 2 种']);
assert.equal(report('W').querySelector('.next-check'),null);
const usd = report('Z').querySelector('.next-check');
assert.deepEqual(preview(usd),['剩 1 种','剩 1 种']);
usd.querySelector('button').click();
assert.deepEqual(selected(),['ZB01','ZC01']);
assert.deepEqual(Array.from(el('proof-credit').options,o=>o.value),['','ZC01','ZC02']);
assert.deepEqual(bundle().input.links,q.links);
assert.deepEqual(errors,[]);
dom.window.close();
console.log('Passed offline receipt priority, alternatives, explicit action, undo and partition checks.');
