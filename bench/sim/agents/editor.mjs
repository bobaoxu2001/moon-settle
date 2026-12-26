// Rule-based, synthetic editor sessions. Every task gets a new DOM and a new
// JavaScript realm. The page is the only source of matching decisions.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Script } from 'node:vm'
import { JSDOM } from 'jsdom'

const fields = {batches:['id','account','currency','day','gross','refund','fee'],
  credits:['id','account','currency','day','amount']}
const roles = [
  ['门店出纳','用内置样本演练，核对图中金额','sample','查看配对图'],
  ['结算专员','用快捷键复算扣费前后的净额','fees','用键盘验算净额'],
  ['平台对账员','从带引号的双表取数，保留账户原文','quoted','核对含逗号的账户'],
  ['接班复核员','忽略交接文件中失效的旧结论','handoff','重新打开证据复算'],
  ['外币会计','独立查看同账户下的两个币种','fx','检查币种隔离'],
  ['夜班稽核员','从逆序流水按编号追踪关联','reverse','核对原有行序'],
  ['凭证保管员','沿用已核实的一条固定关系','linked','复查原有凭证'],
  ['资金调度员','分开处理缺款账户与正常账户','short','复核另一账户的缺款'],
  ['分账运营员','同时处理单笔配对和拆分收款','split','复核独立拆分组'],
  ['月结归档员','导出中文编号的档案供下次复用','archive','保存可重开的输入']
]

function ledger(mode) {
  const ids = ['01','02','03','04']
  const common = {account:'ST01',currency:'CNY',day:1}
  if (mode === 'quoted') common.account = '华南,"门店"'
  const q = {window:3,max_parts:1,budget:50000,batches:[],credits:[]}
  for (const id of ids) {
    const net = id === '04' ? 8100 : 5000
    const fee = mode === 'fees' ? 100 : 0
    const refund = mode === 'fees' ? 250 : 0
    const suffix = id === '04' && mode === 'archive' ? '固定' : id
    q.batches.push({...common,id:'B'+suffix,gross:String(net+fee+refund),fee:String(fee),refund:String(refund)})
    q.credits.push({...common,id:'C'+suffix,amount:String(net)})
  }
  if (mode === 'reverse') { q.batches.reverse(); q.credits.reverse() }
  if (mode === 'linked') q.links = [{batch:'B04',credit:'C04',required:true}]
  if (['fx','short','split'].includes(mode)) {
    const other = mode === 'fx' ? {currency:'USD'} : {account:'ST02'}
    q.batches.push({...q.batches[0],...other,id:'D'})
    q.credits.push({...q.credits[0],...other,id:'E',amount:mode==='split'?'2000':mode==='short'?'4999':'5000'})
    if (mode === 'split') {
      q.max_parts = 2
      q.credits.push({...q.credits[0],...other,id:'F',amount:'3000'})
    }
  }
  return q
}
function csv(q,table) {
  const keys = fields[table]
  const quote = v => '"' + String(v).replaceAll('"','""') + '"'
  return [keys.join(','), ...q[table].map(row=>keys.map(k=>quote(row[k])).join(','))].join('\r\n')
}
function expect(condition, advice) { if (!condition) throw new Error(advice) }

function actor(build,mode,steps) {
  const q = ledger(mode)
  const notes = []
  const note = s => steps.push(s)
  const dom = new JSDOM(build.html,{runScripts:'outside-only'})
  const w = dom.window, d = w.document
  const all = s => [...d.querySelectorAll(s)]
  const one = s => typeof s === 'string' ? d.querySelector(s) : s
  const blobs = new Map()
  let saved, pageError
  Object.assign(w,{Blob,TextDecoder,TextEncoder})
  w.HTMLElement.prototype.scrollIntoView = () => {}
  w.URL.createObjectURL = blob => {
    const url='blob:local-'+blobs.size
    blobs.set(url,blob)
    return url
  }
  w.URL.revokeObjectURL = url => blobs.delete(url)
  w.addEventListener('error',e=>{ pageError=e.message; e.preventDefault() })
  d.addEventListener('click',e=>{
    const link=e.target.closest?.('a')
    if(link) { e.preventDefault(); saved=blobs.get(link.href) }
  })
  function click(s) {
    const el=one(s)
    expect(el && !el.disabled && !el.closest('[hidden]'),'检查不可用的操作控件。')
    el.click()
    expect(!pageError,'检查点击后出现的脚本异常。')
  }
  function edit(s,v) {
    const el=one(s)
    expect(el && !el.disabled,'检查不可编辑的字段。')
    el.value=String(v)
    expect(el.value===String(v),'检查下拉框缺失的可选记录。')
    for(const type of ['input','change']) el.dispatchEvent(new w.Event(type,{bubbles:true}))
  }
  function row(table,id) {
    const node=all('#'+table+' tbody tr').find(r=>r.querySelector('input').value===id)
    expect(node,'无法按编号找回 '+id+'，请检查记录是否丢失。')
    return node
  }
  const input=(table,id,key)=>row(table,id).querySelectorAll('input')[fields[table].indexOf(key)]
  function recalc() {
    if (['fees','reverse','linked'].includes(mode)) {
      d.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',ctrlKey:true,bubbles:true}))
      note('用 Ctrl+Enter 重新核对。')
    } else { click('#run'); note('点击运行核对。') }
  }
  function raw() {
    expect(!one('#raw').hidden && one('#json').textContent,'需要可检查的核对结果。')
    if(!one('#raw').open) click('#raw summary')
    return JSON.parse(one('#json').textContent)
  }
  function inspect(status) {
    const r=raw().output.reports?.find(r=>r.account===q.batches[0].account && r.currency==='CNY')
    expect(r,'请检查主账户报告缺失的原因。')
    const labels={unique:'唯一解',ambiguous:'多解',impossible:'无法配平',limit:'搜索中止'}
    note('主账户为'+labels[r.status]+'，差额 '+r.delta+' 分，展示 '+r.plans.length+' 份方案。')
    expect(!status || r.status===status,'应复查该情形下的判断，预期为'+labels[status]+'。')
    return r
  }
  function file(selector,bytes) {
    const f=one(selector)
    Object.defineProperty(f,'files',{configurable:true,value:[new File([bytes],'ledger')]})
    for(const type of ['input','change']) f.dispatchEvent(new w.Event(type,{bubbles:true}))
  }
  async function wait() {
    for(let i=0;i<30 && one('#import').disabled;i++) await new Promise(resolve=>setImmediate(resolve))
    expect(!one('#import').disabled,'文件读取结束后需要恢复控件。')
  }
  async function upload(data,accept=true) {
    click('#import')
    file('#file',typeof data==='string'?data:JSON.stringify(data))
    await wait()
    const refused=one('#feedback').classList.contains('error')
    note(refused?'JSON 导入被拒绝。':'页面接受 JSON 并重新核对。')
    expect(accept!==refused,'请检查 JSON 文件校验及错误提示。')
  }
  async function pair(left,right,accept=true) {
    if(one('#csv').hidden) click('#csv-toggle')
    file('#csv-batches',left)
    file('#csv-credits',right)
    click('#csv-load')
    await wait()
    const rejected=!one('#csv-error').hidden
    note(rejected?'双表导入被拒绝。':'双表导入成功，导入区收起。')
    expect(accept!==rejected && one('#csv').hidden===accept,'双表导入状态与预期不符，请检查表头和内容校验。')
  }
  async function download(full=true) {
    if(!full && !one('#raw').open) click('#raw summary')
    saved=null
    click(full?'#export':'#save-input')
    expect(saved,'导出操作应生成可读取的文件。')
    const doc=JSON.parse(await saved.text())
    note(full?'读取导出的证据文件。':'读取仅含输入的 JSON。')
    return doc
  }
  function choose(b,c) {
    if(!one('#proof').open) click('#proof summary')
    edit('#proof-batch',b)
    edit('#proof-credit',c)
  }
  function rule(b,c,must) {
    choose(b,c)
    click(must?'#require-link':'#exclude-link')
    note((must?'确认 ':'排除 ')+b+' → '+c+'，规则数为 '+all('.rule').length+'。')
    expect(raw().input.links.some(l=>l.batch===b&&l.credit===c&&l.required===must),'检查凭证是否成功写入核对输入。')
  }
  async function start() {
    for(const script of build.scripts) script.runInContext(dom.getInternalVMContext())
    if(mode==='sample') {
      click(all('.examples button').find(btn=>btn.textContent==='部分确定'))
      note('选择部分确定示例。')
    } else if(mode==='quoted') {
      edit('#max_parts',1)
      await pair(csv(q,'batches'),csv(q,'credits'))
    } else if(mode==='handoff') {
      await upload({input:q,output:{reports:[{status:'impossible'}]}})
    } else await upload(q)
    inspect('ambiguous')
  }
  async function finish() {
    const doc=raw()
    const rs=doc.output.reports
    const extra=rs.find(r=>r.currency==='USD'||r.account==='ST02')
    if(mode==='handoff') {
      const handoff=await download()
      await upload(handoff)
      expect(JSON.stringify(raw().output)===JSON.stringify(handoff.output),'证据复算结果不一致，请检查交接流程。')
      note('交接文件复算结果一致。')
    } else if(mode==='archive') {
      const saved=await download(false)
      expect(saved.batches.some(b=>b.id==='B固定')&&!saved.output,'检查中文编号及输入导出范围。')
      note('输入包保留中文编号且不含旧结果。')
    } else if(mode==='fx'||mode==='short'||mode==='split') {
      const valid=mode==='short'?extra?.delta==='-1':mode==='fx'?extra?.currency==='USD'&&extra.received==='5000':
        extra?.status==='unique'&&extra.plans[0][0].credits.length===2
      expect(valid,'请检查当前操作对独立账户或币种的影响。')
      note('独立分组 '+extra.account+'/'+extra.currency+'，应收 '+extra.expected+'，实收 '+extra.received+'。')
    } else if(mode==='linked') {
      expect(doc.input.links?.some(l=>l.batch==='B04'&&l.required),'检查原有固定组凭证是否被错误清除。')
      note('原始 B04 确认凭证仍在。')
    } else if(mode==='quoted') {
      expect(doc.input.batches.every(b=>b.account===q.batches[0].account),'检查含双引号的账户名称是否完整。')
      note('账户中的引号和逗号均保留。')
    } else if(mode==='reverse') {
      expect(doc.input.batches[0].id==='B04','应保持原始逆序批次，便于逐行比对。')
      note('逆序表格首批仍是 B04。')
    } else if(mode==='fees') {
      expect(all('.net').some(n=>n.textContent==='5,000'),'请检查退款与手续费后的净额展示。')
      note('扣除退款及手续费后仍显示 5,000 分净额。')
    } else {
      expect(all('.map').length===rs[0].plans.length,'请对齐图示与可用方案数。')
      note('图示与当前方案数量一致。')
    }
    expect(!pageError,'请排查试用期间出现的脚本错误。')
  }
  return {q,d,all,one,note,click,edit,row,input,raw,inspect,recalc,upload,pair,download,choose,rule,start,finish,
    notes,friction:s=>notes.push(s),close:()=>w.close()}
}

const invalid = [
  ['batches','B02','id','B01','重复批次编号'],
  ['credits','C03','id','C02','重复入账编号'],
  ['batches','B03','account',' 账户','账户首部空格'],
  ['credits','C02','currency','cny','小写币种'],
  ['credits','C01','amount','5,000','含千位符的入账金额'],
  ['batches','B01','gross','05000','毛额前导零'],
  ['batches','B02','refund','0.5','带小数的退款'],
  ['batches','B03','fee','','漏填手续费'],
  ['credits','C02','day','1000001','超过范围的到账日'],
  ['batches','B02','day','-1','负数结算日'],
  [null,null,'budget','4294967297','过大步数上限'],
  [null,null,'window','366','超过一年的窗口']
]
const tasks = invalid.map(([table,id,key,bad,label])=>['field-location','修正'+label,
  '保留'+label+'的中文提示、字段标记和焦点定位。',p=>{
    const target=table?p.input(table,id,key):p.one('#'+key)
    const old=target.value
    p.edit(target,bad)
    p.note('在 '+(id||'策略')+' 的 '+key+' 输入'+(bad?'“'+bad+'”':'空值')+'。')
    p.recalc()
    expect(p.one('#export').disabled && p.one('#reports .error'),'应阻止带有'+label+'的输入导出。')
    const marked=target.getAttribute('aria-invalid')==='true'
    const focus=p.d.activeElement===target
    const hint=p.d.getElementById(target.getAttribute('aria-describedby'))?.textContent
    p.note('拒绝错误输入。字段标记'+(marked?'可见':'缺失')+'，焦点'+(focus?'已定位':'未定位')+'。')
    if(!focus||!marked||!hint||!/[\u4e00-\u9fff]/.test(hint)) p.friction('校验已拒绝'+label+'，请直接定位并标出错误字段，关联中文修正说明。')
    if(focus) p.edit(p.d.activeElement,old)
    else p.edit(target,old)
    p.recalc()
    p.inspect('ambiguous')
    expect(!target.hasAttribute('aria-invalid'),'修正后应移除旧错误标记。')
  }])

for(const [table,id,label] of [['batches','B02','结算批次'],['credits','C02','银行入账']]) {
  tasks.push(['delete-undo','误删带凭证的'+label+'后找回原行','保留撤销误删并恢复原行序与凭证的能力。',async p=>{
    p.rule('B02','C02',true)
    const before=await p.download()
    const n=p.all('#'+table+' tbody tr').length
    p.click(p.row(table,id).querySelector('.remove'))
    expect(p.all('#'+table+' tbody tr').length===n-1 && p.one('#export').disabled,'删除后应清除旧结果。')
    p.note('删除 '+id+'，表内剩余 '+(n-1)+' 条。')
    const undo=p.all('button').find(b=>b.textContent.includes('撤销删除')&&!b.closest('[hidden]')&&!b.disabled)
    if(undo) {
      p.click(undo)
      p.note('使用撤销删除恢复原行。')
      if(p.one('#export').disabled) p.recalc()
    } else {
      p.friction('误删'+label+'后只能借助备份重开，建议提供撤销删除并恢复相关凭证。')
      await p.upload(before)
    }
    const restored=p.raw().input
    expect(restored[table].map(x=>x.id).join()===before.input[table].map(x=>x.id).join() &&
      restored.links.some(l=>l.batch==='B02'&&l.credit==='C02'&&l.required),'恢复应同时找回行序与关联。')
    p.inspect('ambiguous')
  }])
}
for(const [table,index,label] of [['batches',1,'批次表头'],['credits',3,'流水缺列'],['batches',4,'未闭合引号']]) {
  tasks.push(['csv-line','定位双表中的'+label+'问题','保留'+label+'的中文表名与物理行号。',async p=>{
    const before=await p.download()
    const texts={batches:csv(p.q,'batches'),credits:csv(p.q,'credits')}
    const lines=texts[table].split('\r\n')
    lines[index-1]=index===1?'wrong':index===3?'"A","B"':'"open'
    texts[table]=lines.join('\r\n')
    await p.pair(texts.batches,texts.credits,false)
    const reason=p.one('#csv-error').textContent
    p.note('读取错误位置提示：'+reason.slice(0,100))
    expect(JSON.stringify(p.raw().input)===JSON.stringify(before.input),'损坏的文件不应覆盖原表。')
    if(!reason.includes(table==='credits'?'入账':'批次')||!new RegExp('第\\s*'+index+'\\s*行').test(reason)) {
      p.friction('原表已保留，建议将'+label+'错误位置直写为中文表名和第 '+index+' 行。')
    }
    p.click('#csv-close')
    p.inspect('ambiguous')
  }])
}
tasks.push(
  ['third-plan','验证两张图里相同的关系是否固定','保留第三种配法的局部对照，避免误认固定组。',p=>{
    const report=p.inspect('ambiguous')
    const control=p.one('.another')
    expect(control&&report.stability.filter(x=>x==='variable').length===3,'需要可展开的反例来解释隐藏多解。')
    p.click(control)
    const changes=p.all('.alternative-row')
    p.note('反例展示 '+changes.length+' 条变动，首条为 '+changes[0]?.textContent+'。')
    expect(changes.length>=2 && changes.every(el=>el.textContent.includes('5,000')),'只应列出变化的对应关系。')
    p.click(control)
    expect(p.one('.alternative').hidden,'反例应可收起。')
  }],
  ['proof-chain','先确认一对再排除另一对','保留规则下唯一解的条件标注。',p=>{
    p.rule('B01','C01',true)
    expect(p.inspect('ambiguous').stability.filter(s=>s==='forced').length===2,'第一张凭证后应只有两组固定。')
    p.rule('B02','C03',false)
    p.inspect('unique')
    expect(p.one('.conditional'),'唯一结论应说明凭证前提。')
  }],
  ['proof-undo','撤销一次排除并保留确认','保留逐步撤销和剩余规则计数。',p=>{
    p.rule('B01','C01',true); p.rule('B02','C03',false)
    p.inspect('unique')
    p.click('#proof-undo')
    p.inspect('ambiguous')
    expect(!p.raw().input.links.some(l=>!l.required),'撤销排除规则时应保留第一条确认。')
  }],
  ['proof-conflict','排查两条相互冲突的回单','保留凭证冲突诊断和单条移除。',p=>{
    p.rule('B01','C01',true); p.rule('B02','C01',true)
    expect(p.inspect('impossible').diagnosis.code==='evidence','需要明确区分凭证冲突与金额差异。')
    p.click(p.all('.rule button').at(-1))
    p.inspect('ambiguous')
  }],
  ['duplicate-link','拦截同一对记录上的相反规则','保留重复关联阻止与替换提示。',p=>{
    p.rule('B01','C02',false)
    p.choose('B01','C02')
    expect(p.one('#require-link').disabled && p.one('#exclude-link').disabled,'重复关联不应允许提交。')
    p.note('确认与排除均不可重复提交。')
    p.click(p.all('.rule button').at(-1))
    p.rule('B01','C02',true)
    p.inspect('ambiguous')
  }],
  ['identity','替换入账编号后检查历史规则','保留改名后移除旧规则的提示，避免错用重复编号。',p=>{
    p.rule('B02','C02',true)
    p.edit(p.input('credits','C02','id'),'R02')
    p.note('将 C02 改为 R02。')
    expect(!p.one('#proof-notice').hidden && p.one('#proof-undo').disabled,'改名应提示清除旧规则并禁用旧撤销。')
    p.recalc()
    p.inspect('ambiguous')
    expect(!p.raw().input.links?.some(l=>l.credit==='C02'),'已失效的规则仍存在。')
  }],
  ['delta','查找少收一分并按差额修正','保留有方向的精确差额和逐组试算。',p=>{
    const amount=p.input('credits','C02','amount')
    p.edit(amount,4999); p.recalc()
    const r=p.inspect('impossible')
    expect(r.delta==='-1'&&r.diagnosis.code==='delta','应明确显示少收一分。')
    p.edit(amount,Number(amount.value)-Number(r.delta)); p.recalc()
    p.inspect('ambiguous')
  }],
  ['time-window','延迟一笔入账后试算所需窗口','保留最短必要窗口提示和一键试算。',p=>{
    p.edit(p.input('credits','C03','day'),5); p.recalc()
    const r=p.inspect('impossible')
    expect(r.diagnosis.min_window===4,'必要到账窗口应为四天。')
    p.click('.report .jump')
    p.inspect('ambiguous')
  }],
  ['early-credit','识别先于结算的银行入账','保留对提前入账的解释，不推荐无效的延长窗口。',p=>{
    const date=p.input('credits','C01','day')
    p.edit(date,0); p.recalc()
    const r=p.inspect('impossible')
    expect(r.diagnosis.code==='window'&&r.diagnosis.min_window===null,'提前入账不能用更长延迟解释。')
    p.edit(date,1); p.recalc()
    p.inspect('ambiguous')
  }],
  ['budget','用很小的预算试算并恢复','保留预算不足时隐藏不完整方案的处理。',p=>{
    p.edit('#budget',1); p.recalc()
    expect(p.inspect('limit').plans.length===0,'预算耗尽时不应显示不完整方案。')
    p.edit('#budget',p.q.budget); p.recalc()
    p.inspect('ambiguous')
  }],
  ['json-duplicate','拒绝重复字段且保留正在复核的凭证','保留严格 JSON 校验与失败后原表。',async p=>{
    p.rule('B01','C03',false)
    const file=await p.download(false)
    await p.upload('{"window":0,'+JSON.stringify(file).slice(1),false)
    expect(JSON.stringify(p.raw().input)===JSON.stringify(file),'重复字段不能覆盖原始凭证。')
    p.inspect('ambiguous')
  }],
  ['async-edit','在读取文件时更改搜索上限','保留读取期间对新编辑的保护。',async p=>{
    const pending=p.upload(p.q,false)
    p.edit('#budget',31000)
    await pending
    expect(p.one('#budget').value==='31000','未完成的读取覆盖了较新的编辑。')
    p.recalc(); p.inspect('ambiguous')
  }],
  ['reopen','篡改旧唯一结论再重新打开','保留按输入重新计算的证据交接方式。',async p=>{
    const file=await p.download()
    file.output.reports[0].status='unique'
    p.note('将旧结果标为唯一解后重新打开。')
    await p.upload(file)
    p.inspect('ambiguous')
  }]
)

export async function run(root) {
  const source=await readFile(join(root,'dist','moon-settle.html'),'utf8')
  // Compile the two unchanged inline scripts once; never share their globals.
  const scripts=[]
  const html=source.replace(/<script>([\s\S]*?)<\/script>/g,(_,code)=>{
    scripts.push(new Script(code))
    return ''
  })
  const results=[]
  for(const [topic,mission,keep,perform] of tasks) {
    for(const [role,preference,mode,follow] of roles) {
      const id='W'+String(results.length+1).padStart(3,'0')
      const steps=['打开独立离线编辑器，准备'+role+'的合成记录。']
      const p=actor({html,scripts},mode,steps)
      let status='ok',advice=keep
      try {
        await p.start()
        await perform(p)
        await p.finish()
        if(p.notes.length) { status='friction'; advice=p.notes.join(' ') }
      } catch(error) {
        status='blocked'
        advice=String(error.message).slice(0,140)
        steps.push('停止于未通过的检查：'+advice)
      } finally { p.close() }
      results.push({id,profile:role+' · '+preference,goal:mission+'，并'+follow,steps,status,topic,advice})
    }
  }
  return results
}
