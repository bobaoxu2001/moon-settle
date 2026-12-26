// Exercise the real compiled trial without calling GitHub or filing feedback.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM, VirtualConsole} from 'jsdom';

const html = readFileSync('dist/site/index.html','utf8');
const repo = 'https://github.com/bobaoxu2001/moon-settle';
const issue = name => repo + '/issues/new?template=' + name + '.yml';
const discussion = 'https://github.com/moonbitlang/core/discussions/5375';
for (const hash of ['', '#en']) {
  const errors = [];
  const logs = new VirtualConsole();
  logs.on('jsdomError',e=>errors.push(e.message));
  const dom = new JSDOM(html,{
    runScripts:'dangerously', virtualConsole:logs,
    url:'https://example.invalid/moon-settle/'+hash,
    beforeParse(w) {
      Object.assign(w,{TextDecoder,TextEncoder});
      w.fetch = w.navigator.sendBeacon = w.XMLHttpRequest.prototype.open =
        () => {throw new Error('Unexpected network request')};
    }
  });
  const {document:d} = dom.window;
  const el = id => d.getElementById(id);
  const click = id => el(id).click();
  const check = (step, fixed, count, match) => {
    assert.deepEqual(errors,[]);
    assert.equal(el('meter').value,step);
    const total=[6,6,2,1][step-1];
    assert.equal(parseInt(el('count').textContent,10),total);
    const rows=Array.from(el('count-grid').rows);
    assert.equal(rows.length,4);
    for(const row of rows)
      assert.equal(Array.from(row.cells).slice(1).reduce((n,cell)=>n+Number(cell.textContent),0),total);
    assert.equal(rows[2].cells[3].textContent,step===4?'1':step===3?'1':'2');
    assert.equal(el('facts').children.length,Math.max(0,step-2));
    assert.equal(el('views').children.length,count);
    assert.equal(d.querySelectorAll('#views [aria-pressed=true]').length,1);
    assert.equal(d.querySelectorAll('.row.fixed').length,2*fixed);
    assert.equal(el('lines').children.length,8);
    assert.match(el('mapping').textContent,new RegExp('B03 → '+match));
    assert.match(el('mapping').textContent,/B04 → C04/);
    assert.equal(el('back').hidden,step===1);
  };
  assert.equal(d.documentElement.lang,hash?'en':'zh-CN');
  assert.match(el('community-feedback').textContent,hash?/Reply in the MoonBit discussion/:/社区原帖留言/);
  check(1,1,2,'C03');
  assert.match(el('mapping').textContent,/B04 → C04, 8100 (分|CNY cents), (固定|fixed)/);
  el('views').lastElementChild.click();
  check(1,1,2,'C03');
  click('next');
  check(2,1,3,'C02');
  el('views').firstElementChild.click();
  check(2,1,3,'C03');
  assert.match(el('headline').textContent,/B03 → C03/);
  el('back').focus();
  click('back');
  assert.equal(d.activeElement,el('next'));
  click('next');
  check(2,1,3,'C03');
  click('lang');
  assert.equal(dom.window.location.hash,hash?'#zh/2/1':'#en/2/1');
  assert.equal(d.documentElement.lang,hash?'zh-CN':'en');
  check(2,1,3,'C03');
  el('views').lastElementChild.click();
  check(2,1,3,'C02');
  click('next');
  check(3,2,2,'C03');
  click('next');
  check(4,4,1,'C03');
  click('back');
  check(3,2,2,'C03');
  click('next');
  click('next');
  check(1,1,2,'C03');
  assert.equal(el('trial-feedback').href,issue('trial'));
  assert.equal(el('dev-feedback').href,issue('integration'));
  assert.equal(el('community-feedback').href,discussion);
  assert.match(el('community-feedback').textContent,hash?/社区原帖留言/:/Reply in the MoonBit discussion/);
  const destinations = [repo, discussion, issue('trial'), issue('integration'), repo + '/releases/latest'];
  assert.deepEqual(Array.from(d.links,a=>a.href).sort(),destinations.sort());
  for (const a of d.links) {
    assert.equal(a.target,'_blank');
    assert.equal(a.rel,'noreferrer');
  }
  assert.equal(d.querySelector('input,form,iframe,script[src],img[src],link[href]'),null);
  assert.equal(dom.window.localStorage.length + dom.window.sessionStorage.length,0);
  dom.window.close();
}
const lab = new JSDOM(readFileSync('dist/moon-settle.html','utf8'));
assert.deepEqual(Array.from(lab.window.document.querySelectorAll('footer a'),a=>a.href),
                 [issue('trial'),issue('integration')]);
lab.window.close();
console.log('Trial passed in both languages, including undo, replay and fixed feedback links.');

// Reopening a deep link must never change the receipt set or confuse a count
// with one of the example plans. Ignore coordinates outside the fixed demo.
for(const [hash,step,view,expanded] of [['#zh/2/3/counts',2,3,true],
  ['#en/3/2/counts',3,2,true],['#zh/4/3',4,1,false],['#en/9/1/other',1,1,false]]) {
  const t=new JSDOM(html,{url:'https://example.invalid/'+hash,runScripts:'dangerously'});
  const d=t.window.document;
  assert.equal(d.querySelector('#meter').value,step);
  assert.equal(d.querySelector('#support').open,expanded);
  assert.equal(d.querySelector('#reading').hidden,!expanded);
  assert.equal(d.querySelector('#views').children[view-1].getAttribute('aria-pressed'),'true');
  if(expanded) {
    d.querySelector('#lang').click();
    assert.ok(t.window.location.hash.endsWith('/counts'));
    d.querySelector('#support summary').click();
    await new Promise(resolve=>t.window.setTimeout(resolve,1));
    assert.ok(!t.window.location.hash.endsWith('/counts'));
  }
  t.window.close();
}
const editor=new JSDOM(readFileSync('dist/moon-settle.html','utf8'),{
  runScripts:'dangerously',beforeParse(w){w.HTMLElement.prototype.scrollIntoView=()=>{}}
});
const doc=editor.window.document;
Array.from(doc.querySelectorAll('.examples button')).find(b=>b.textContent.includes('部分确定')).click();
const table=doc.querySelector('.counts table');
assert.equal(table.tBodies[0].rows.length,4);
assert.deepEqual(Array.from(table.rows[3].cells,c=>c.textContent),['B03','2','2','2','0']);
assert.deepEqual(Array.from(table.rows[4].cells,c=>c.textContent),['B04','0','0','0','6']);
editor.window.close();
console.log('Restored deep links and compared offline matrix counts.');
