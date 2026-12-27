// Inlined by web/build.mjs inside the trial. Only the four fixed demo plans
// and known, still-variable pairs can enter this exercise through a URL.
let practicing = false, checks = [], picked = '';
const initial = {batch:'B01',credit:'C01',required:false};
const key = c => c.batch.slice(-1) + c.credit.slice(-1);
const label = c => c.batch + ' → ' + c.credit;
const worst = c => Math.max(Number(c.confirmed), Number(c.excluded));
const questionSet = steps => JSON.parse(reviewPairs(JSON.stringify({
  ...ledger, links:[initial, ...steps.map(({batch,credit,required})=>({batch,credit,required}))]
})));
function restoreReview(hash) {
  const match = /^#(zh|en)\/review((?:\/[1-3][1-3][yn]){0,3})(?:\/([1-3][1-3]))?$/.exec(hash);
  if (!match) return false;
  const path = [];
  for (const token of match[2].split('/').slice(1)) {
    const choice = questionSet(path).choices.find(c=>key(c)===token.slice(0,2));
    if (!choice) return false;
    path.push({...choice,required:token[2]==='y'});
  }
  if (match[3] && !questionSet(path).choices.some(c=>key(c)===match[3])) return false;
  checks=path;
  picked=match[3]||'';
  en=match[1]==='en';
  return true;
}
function reviewPath() {
  return '/review' + checks.map(c=>'/'+key(c)+(c.required?'y':'n')).join('') + (picked?'/'+picked:'');
}
function reviewAction(focus) {
  render();
  remember();
  if (focus) $(focus).focus({preventScroll:true});
}
function selectPair(id,focus) {
  picked=id;
  reviewAction(focus);
}
$('guided').onclick=()=>{practicing=false;reviewAction()};
$('practice').onclick=()=>{practicing=true;reviewAction()};
$('pair-select').onchange=e=>selectPair(e.target.value);
$('undo-check').onclick=()=>{
  if (checks.length) selectPair(key(checks.pop()),'pair-select');
};
$('reset-check').onclick=()=>{checks=[];selectPair('','pair-select')};

function renderReview() {
  const {choices,counts:{total}} = questionSet(checks);
  const best=choices[0], current=choices.find(c=>key(c)===picked) || best;
  const answer = yes => yes ? T('确认','Yes') : T('排除','No');
  const make = (tag,text) => {
    const el=document.createElement(tag);
    el.textContent=text;
    return el;
  };
  $('feedback-title').textContent=T('你先查了哪一对？依据是什么？','Which pair did you check first, and why?');
  $('remaining').textContent=T('剩 '+total+' / 4 种',total+' of 4 left');
  $('pair-caption').textContent=current
    ? T('这笔配对成立吗？ ','Does this pair match? ')+label(current)
    : T('符合全部模拟凭证的配法','The plan that fits every simulated receipt');
  const head=document.createElement('tr');
  head.append(make('th',T('方案','Plan')),...ledger.batches.map(b=>make('th',b.id)));
  if (current) head.append(make('th',T('若核查','If checked')));
  for (const cell of head.cells) cell.scope='col';
  $('plan-head').replaceChildren(head);
  $('plan-body').replaceChildren();
  reviewPlans.forEach((plan,i)=>{
    if (!checks.every(c=>(plan[c.batch]===c.credit)===c.required)) return;
    const tr=document.createElement('tr');
    const id=make('th','ABCD'[i]);
    id.scope='row';
    tr.append(id);
    const yes=current && plan[current.batch]===current.credit;
    for (const {id} of ledger.batches) {
      const cell=make('td',plan[id]);
      if (current && current.batch===id) cell.dataset.answer=yes?'yes':'no';
      tr.append(cell);
    }
    if (current) {
      const result=make('td',answer(yes));
      result.dataset.answer=yes?'yes':'no';
      tr.append(result);
    }
    $('plan-body').append(tr);
  });
  $('checks').replaceChildren(...[initial,...checks].map((c,i)=>{
    const li=document.createElement('li');
    const after=c.required ? c.confirmed : c.excluded;
    li.append(make('span',answer(c.required)+' · '+label(c)),make('b',i?
      (Number(c.confirmed)+Number(c.excluded))+' → '+after:T('已知','Given')));
    return li;
  }));
  const select=$('pair-select');
  select.replaceChildren(...choices.map(c=>{
    const option=make('option',label(c));
    option.value=key(c);
    return option;
  }));
  $('undo-check').disabled=!checks.length;
  $('reset-check').disabled=!checks.length && !picked;
  $('review-step').textContent=T('模拟核查 · '+checks.length+' 次','Checks made · '+checks.length);
  $('fork').hidden=select.hidden=!current;
  $('rank').replaceChildren();
  if (!current) {
    $('question').textContent=T('只剩一种配法','One plan remains');
    $('rank').textContent=T('在这些模拟凭证下，每笔款项的归属都已确定。撤销一次，试试另一个答案。','The simulated receipts now fix every match. Undo one check to try the other outcome.');
    return;
  }
  select.value=key(current);
  $('question').textContent=T('选择一对来核查','Pick a pair to check');
  // The UI compares the worst branches. Ranking and all counts come from MoonBit.
  const other=worst(current)===worst(best)?choices.find(c=>worst(c)>worst(best)):best;
  const hint=worst(current)===worst(best)
    ? T('不论确认还是排除，最多剩 '+worst(current)+' 种。只查一对时，没有其他选择能保证剩得更少。',
        'Either answer leaves at most '+worst(current)+'. No single check guarantees fewer.')
    : T('最坏还剩 '+worst(current)+' 种。换查 '+label(best)+'，最多只剩 '+worst(best)+' 种。',
        'Up to '+worst(current)+' plans could remain. Checking '+label(best)+' leaves at most '+worst(best)+'.');
  $('rank').append(make('span',hint));
  if (other) {
    const compare=make('button',T('对比 ','Compare ')+label(other)+' · '+other.confirmed+' / '+other.excluded);
    compare.onclick=()=>selectPair(key(other),'pair-select');
    $('rank').append(compare);
  }
  for (const [id,required] of [['yes',true],['no',false]]) {
    const n=required?current.confirmed:current.excluded;
    const button=$(id);
    const result=T('剩 '+n+' 种',n+(n==='1'?' plan':' plans'));
    button.replaceChildren(answer(required),make('strong',result));
    button.setAttribute('aria-label',label(current)+' · '+answer(required)+' · '+result);
    $('fork').querySelectorAll('.branch span')[required?0:1].style.flexGrow=n;
    button.onclick=()=>{
      checks.push({...current,required});
      selectPair('',n==='1'?'undo-check':'pair-select');
    };
  }
}
