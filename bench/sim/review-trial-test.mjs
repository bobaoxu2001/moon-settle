// Test the compiled, offline exercise against four hand-listed feasible plans.
// Each string gives credit suffixes in B01..B04 order. B01 → C01 is excluded.
import {JSDOM, VirtualConsole} from 'jsdom';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const html=readFileSync('dist/site/index.html','utf8');
const truth=['2134','2314','3124','3214'];
const errors=[];
function open(hash) {
  const logs=new VirtualConsole();
  logs.on('jsdomError',e=>errors.push(e.message));
  const dom=new JSDOM(html,{
    url:'https://example.invalid/'+hash, runScripts:'dangerously', virtualConsole:logs,
    beforeParse(w) {
      Object.assign(w,{TextDecoder,TextEncoder});
      w.fetch=w.navigator.sendBeacon=w.XMLHttpRequest.prototype.open=()=>{throw Error('Network request')};
    }
  });
  const el=id=>dom.window.document.getElementById(id);
  const plans=()=>Array.from(el('plan-body').rows,r=>
    Array.from(r.cells).slice(1,5).map(c=>c.textContent.slice(-1)).join('')).sort();
  return {dom,el,plans};
}
const {dom,el,plans}=open('#zh/review');
function pick(key) {
  el('pair-select').value=key;
  el('pair-select').dispatchEvent(new dom.window.Event('change'));
}
let branches=0;
function visit(rows) {
  assert.deepEqual(errors,[]);
  assert.deepEqual(plans(),rows);
  assert.equal(el('fork').hidden,rows.length===1);
  assert.equal(el('pair-select').hidden,rows.length===1);
  const expected=[];
  for (const b of '1234') for (const c of '1234') {
    const yes=rows.filter(p=>p[b-1]===c);
    if (yes.length && yes.length<rows.length) expected.push({id:b+c,yes,no:rows.filter(p=>!yes.includes(p))});
  }
  const worst=q=>Math.max(q.yes.length,q.no.length);
  expected.sort((a,b)=>worst(a)-worst(b));
  assert.deepEqual(Array.from(el('pair-select').options,o=>o.value),expected.map(q=>q.id));
  for (const q of expected) {
    pick(q.id);
    for (const side of ['yes','no']) {
      assert.equal(el('plan-body').querySelectorAll('td:last-child[data-answer='+side+']').length,q[side].length);
      assert.match(el(side).querySelector('strong').textContent,new RegExp(String(q[side].length)));
      el(side).click();
      branches++;
      visit(q[side]);
      el('undo-check').click();
      assert.equal(el('pair-select').value,q.id);
      assert.deepEqual(plans(),rows);
    }
  }
}
assert.equal(el('pair-select').value,'12');
el('rank').querySelector('button').click();
assert.equal(el('pair-select').value,'22');
el('no').click();
assert.equal(dom.window.location.hash,'#zh/review/22n');
el('lang').click();
assert.equal(dom.window.location.hash,'#en/review/22n');
assert.match(el('question').textContent,/pair/);
el('guided').click();
assert.equal(el('exercise').hidden,true);
el('practice').click();
assert.deepEqual(plans(),truth.slice(0,3));
el('reset-check').click();
visit(truth);
dom.window.close();
for (const [hash,expected] of [['#zh/review/22y',['3214']],['#en/review/12n/21',['3124','3214']]]) {
  const t=open(hash);
  assert.deepEqual(t.plans(),expected);
  t.dom.window.close();
}
for (const hash of ['#zh/review/11y','#en/review/12y/12n','#en/review/44','#zh/review/personal']) {
  const t=open(hash);
  assert.equal(t.el('exercise').hidden,true);
  assert.equal(t.el('meter').value,1);
  t.dom.window.close();
}
assert.deepEqual(errors,[]);
console.log('Checked every selectable pair, outcome and undo across',branches,'synthetic branches.');
