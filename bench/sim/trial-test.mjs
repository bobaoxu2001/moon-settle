// Exercise the real compiled trial without calling GitHub or filing feedback.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM, VirtualConsole} from 'jsdom';

const html = readFileSync('dist/site/index.html','utf8');
const repo = 'https://github.com/bobaoxu2001/moon-settle';
const issue = name => repo + '/issues/new?template=' + name + '.yml';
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
  click('lang');
  assert.equal(dom.window.location.hash,hash?'#zh':'#en');
  assert.equal(d.documentElement.lang,hash?'zh-CN':'en');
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
  for (const a of d.links) {
    assert.ok(a.href.startsWith(repo));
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
