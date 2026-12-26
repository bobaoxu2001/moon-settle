// Deterministic goal-driven sessions. The oracle enumerates the 24 permutations
// of the four synthetic credits independently of the production solver.
import {Script} from 'node:vm';
import {JSDOM, VirtualConsole} from 'jsdom';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';

function permutations(xs) {
  if (xs.length===0) return [[]];
  return xs.flatMap((x,i) => permutations(xs.filter((_,j)=>j!==i)).map(t=>[x,...t]));
}
function feasible(ledger, stage) {
  return permutations(ledger.credits).filter(cols=>cols.every((c,i)=>{
    const b=ledger.batches[i];
    if (stage>=3 && b.id==='B01' && c.id!=='C01') return false;
    if (stage>=4 && b.id==='B02' && c.id==='C03') return false;
    return c.account===b.account && c.currency===b.currency && c.day>=b.day &&
      c.day<=b.day+ledger.window && BigInt(c.amount)===BigInt(b.gross)-BigInt(b.fee)-BigInt(b.refund);
  })).map(cols=>cols.map(c=>c.id));
}
const routes=['首次试用，逐步推进','稽核复查，优先对照末张图','反向复盘，先看结论再回退','双语培训，途中切换语言','复测人员，重置后重做'];
const targets=['分清展示的方案与全部可行配法','核对某一批次的每个可能去向','交接当前图和凭证进度给同事','回看刚才选中的图，避免重新查找','核实图上的固定关系和凭证数'];
const base='https://example.invalid/moon-settle/';
function open(html, url, errors) {
  const console=new VirtualConsole();
  console.on('jsdomError',e=>errors.push(e.message));
  const dom=new JSDOM(html.page,{url,virtualConsole:console,runScripts:'outside-only',beforeParse(w){
    Object.assign(w,{TextDecoder,TextEncoder});
    w.fetch=w.navigator.sendBeacon=w.XMLHttpRequest.prototype.open=()=>{throw Error('Unexpected network')};
  }});
  for(const script of html.scripts) script.runInContext(dom.getInternalVMContext());
  return dom;
}
class Reviewer {
  constructor(id, route, locale, stage, task, truth) {
    Object.assign(this,{id,route,locale,stage,task,truth});
    this.row=(route+stage+Number(locale==='en'))%4;
    this.batch='B0'+(1+this.row);
    this.steps=[];
    this.errors=[];
  }
  observe() {
    assert.deepEqual(this.errors,[]);
    const d=this.d;
    const plans=[...d.querySelectorAll('#views button')];
    const choice=plans.findIndex(v=>v.getAttribute('aria-pressed')==='true');
    const matches=[...d.querySelector('#mapping').textContent.matchAll(/(B0[1-4]) → (C0[1-4])/g)];
    const map=Object.fromEntries(matches.map(([,b,c])=>[b,c]));
    const lang=d.documentElement.lang.split('-')[0];
    return {stage:d.querySelector('progress').value,choice,plans,lang,
      map: Object.keys(map).sort().map(b=>map[b]).join(' '),
      facts:d.querySelectorAll('#facts li').length, fixed:d.querySelectorAll('#batches .fixed').length};
  }
  log(what) {
    const s=this.observe();
    this.steps.push(what+' → '+s.lang+' 第'+s.stage+'步，图'+(s.choice+1)+'，'+s.map+'，'+s.facts+' 条凭证');
    return s;
  }
  press(id) {
    const el=this.d.getElementById(id);
    assert.ok(el && !el.hidden&&!el.disabled,id);
    el.click();
    return this.log(el.id==='back'?'后退':el.id==='lang'?'换语言':'推进或重新开始');
  }
  inspectLast(){
    const s=this.observe();
    if(s.plans.length>1 && s.choice!==s.plans.length-1){
      s.plans.at(-1).click();
      this.log('选择最后一张图');
    }
  }
  perform(html) {
    const {route,locale,stage,task,truth,batch,row,steps}=this;
    const start=route===3?(locale==='en'?'zh':'en'):locale;
    const dom=open(html,base+'#'+start,this.errors);
    this.d=dom.window.document;
    const goal='第'+stage+'步，'+targets[task].replace('某一批次',batch);
    const profile=routes[route]+' · '+(locale==='en'?'英文':'中文');
    const report=(status,topic,advice)=>({id:this.id,profile,goal,steps,status,topic,advice});
    try {
      this.log('打开合成试用页');
      if(route===2 || route===4) {
        for(let i=0;i<4 && this.observe().stage!==4;i++) this.press('next');
        if(route===4) this.press('next');
      }
      if(route===3) this.press('lang');
      for(let i=0;i<4 && this.observe().stage!==stage;i++) {
        if(route===1) this.inspectLast();
        this.press(this.observe().stage>stage?'back':'next');
      }
      if(route===1) this.inspectLast();
      if(route===3 && this.observe().plans.length>1) {
        this.observe().plans[1].click();
        this.log('核对第二张图');
      }
      const current=this.log('核对目标状态');
      const fixed=truth[0].filter((c,i)=>truth.every(p=>p[i]===c)).length;
      if(current.stage!==stage || current.lang!==locale || current.facts!==Math.max(0,stage-2) ||
         fixed!==current.fixed || !truth.some(cols=>cols.join(' ')===current.map))
        return report('blocked','trial-correctness','图示、凭证或固定组与逐项枚举不一致，暂停推断并检查展示状态。');
      if(task===0) {
        const label=this.d.querySelector('.summary')?.textContent||'';
        const shown=current.plans.length;
        const count=label.match(/(\d+)\s*(?:种可行配法|feasible plans?)/i)?.[1];
        steps.push('图示 '+shown+' 张，排列复核 '+truth.length+' 种，标题标注总数 '+(count??'未见'));
        if(count && Number(count)!==truth.length)
          return report('blocked','plan-total','总数与枚举不符，需要校正凭证约束下的计数。');
        if(!count && shown!==truth.length)
          return report('friction','plan-total','标题只有固定组数。请在 '+shown+' 张示例旁标明共有 '+truth.length+' 种可行配法。');
        return report('ok','plan-total','本步共有 '+truth.length+' 种配法。保留可与示例张数核对的数量信息。');
      }
      if(task===1) {
        const expected=[1,2,3,4].map(n=>truth.filter(p=>p[row]==='C0'+n).length);
        const details=[...this.d.querySelectorAll('details')].find(el=>el.querySelector('table'));
        if(details) details.open=true;
        const tr=[...this.d.querySelectorAll('table tr')].find(t=>t.cells[0]?.textContent.trim()===batch);
        const got=tr && Array.from(tr.cells).slice(1).map(td=>Number(td.textContent.trim()));
        steps.push(batch+' 在 C01 至 C04 的枚举次数 '+expected.join('/')+'，读到 '+(got?.join('/')||'无逐笔计数'));
        if(!got) {
          const seen=new Set();
          for (let i=0;i<current.plans.length;i++) {
            this.observe().plans[i].click();
            seen.add(this.observe().map.split(' ')[row]);
          }
          steps.push('逐图核对，找到 '+[...seen].join('、'));
          return report('friction','pair-frequency','逐图只读到 '+seen.size+' 个去向，不能据此推断全体。请给出 '+batch+' 在各入账下的出现次数。');
        }
        if(got.join()!==expected.join()) return report('blocked','pair-frequency','检查 '+batch+' 的存在次数和入账列顺序。');
        return report('ok','pair-frequency','保留 '+batch+' 的次数表（'+got.join('/')+'），并强调出现次数不代表付款概率。');
      }
      if(task===2) {
        const url=dom.window.location.href;
        const copy=open(html,url,this.errors);
        try {
          this.d=copy.window.document;
          const restored=this.log('在全新页面打开 '+new URL(url).hash);
          if(restored.stage!==stage || restored.lang!==locale || restored.map!==current.map)
            return report('friction','resume-link','重开后回到第'+restored.stage+'步图'+(restored.choice+1)+'。让链接保留语言、第'+stage+'步和图'+(current.choice+1)+'，不携带账本。');
          return report('ok','resume-link','保留只含演示状态的链接，重开仍可核对第'+stage+'步图'+(current.choice+1)+'。');
        } finally {copy.window.close()}
      }
      if(task===3) {
        if (stage===4) this.press('back');
        else this.press('next');
        const restored=this.press(stage===4?'next':'back');
        if(restored.map!==current.map || restored.choice!==current.choice)
          return report('friction','plan-memory','往返后图'+(current.choice+1)+'变成图'+(restored.choice+1)+'。按步骤记住刚核对的方案，重新试用时再清空。');
        return report('ok','plan-memory','保留步骤往返时的选图状态，第'+stage+'步的图'+(current.choice+1)+'可以继续核对。');
      }
      steps.push('独立枚举得 '+fixed+' 组固定，界面显示 '+current.fixed+' 组');
      return report('ok','evidence-state','保留 '+current.facts+' 条凭证与 '+fixed+' 组固定的同步更新，方便解释约束对结论的影响。');
    } finally {dom.window.close()}
  }
}
export async function run(root) {
  const scripts=[];
  const page=readFileSync(join(root,'dist/site/index.html'),'utf8').replace(/<script>([\s\S]*?)<\/script>/g,(_,source)=>{
    scripts.push(new Script(source));
    return '';
  });
  assert.equal(scripts.length,2);
  const html={page,scripts};
  const sample=JSON.parse(readFileSync(join(root,'examples/partial.json'),'utf8'));
  const result=[];
  for (let stage=1;stage<=4;stage++) {
    const truth=feasible(sample,stage);
    for (const locale of ['zh','en']) for(let route=0;route<5;route++) for(let task=0;task<5;task++){
      const agent=new Reviewer('T'+String(result.length+1).padStart(3,'0'),route,locale,stage,task,truth);
      result.push(agent.perform(html));
      if(result.length%5===0) await new Promise(resolve=>setImmediate(resolve));
    }
  }
  return result;
}
