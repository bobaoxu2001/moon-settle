// Synthetic, deterministic sessions. Only the compiled page computes results.
// The file picker, downloaded bytes and scrolling are simulated at the DOM boundary.
import { readFile } from 'node:fs/promises'
import { JSDOM } from 'jsdom'

function check(condition, reason) {
  if (!condition) throw new Error(reason)
}

function expectLag(report, expected) {
  const actual = report.diagnosis.min_window
  check(report.diagnosis.code === 'window','The failure was not classified as a timing issue.')
  check(actual === expected, 'Expected diagnosis.min_window to be ' +
    (expected === null ? 'null' : 'the number ' + expected) + ', received ' + JSON.stringify(actual) + '.')
}

function session(html, steps) {
  const downloads = new Map()
  const errors = []
  let saved
  const dom = new JSDOM(html, {
    runScripts: 'dangerously', // trusted local build only; no subresource loader
    beforeParse(w) {
      Object.assign(w, { Blob, TextDecoder, TextEncoder })
      w.HTMLElement.prototype.scrollIntoView = () => {}
      w.URL.createObjectURL = blob => {
        const url = 'blob:simulation-' + downloads.size
        downloads.set(url, blob)
        return url
      }
      w.URL.revokeObjectURL = url => downloads.delete(url)
      w.document.addEventListener('click', e => {
        const a = e.target.closest?.('a')
        if (!a) return
        e.preventDefault()
        if (a.download) saved = downloads.get(a.href)
      })
      w.addEventListener('error', e => {
        errors.push(e.message)
        e.preventDefault()
      })
    }
  })
  const w = dom.window
  const d = w.document
  const note = text => steps.push(text)
  const all = selector => [...d.querySelectorAll(selector)]
  function get(selector) {
    const node = typeof selector === 'string' ? d.querySelector(selector) : selector
    check(node, 'Missing control: ' + selector)
    return node
  }
  function click(selector, action) {
    const node = get(selector)
    check(!node.disabled && !node.closest('[hidden]'), 'Unavailable control: ' + (node.id || node.className))
    if (action) note(action)
    node.click()
  }
  function open(id) {
    if (!get(id).open) click(id + ' > summary')
  }
  function edit(selector, value, label) {
    const node = get(selector)
    check(!node.disabled, 'Disabled field: ' + node.id)
    node.value = String(value)
    check(node.value === String(value), 'Unavailable field value: ' + value)
    for (const type of ['input', 'change']) node.dispatchEvent(new w.Event(type, {bubbles:true}))
    note('Set ' + (label || node.id) + ' to ' + value + '.')
  }
  function cell(table, index, field, value) {
    const columns = table === 'batches' ? ['id','account','currency','day','gross','refund','fee']
      : ['id','account','currency','day','amount']
    const row = get(all('#' + table + ' tbody tr')[index])
    const input = row.querySelectorAll('input')[columns.indexOf(field)]
    edit(input, value, table + '[' + index + '].' + field)
  }
  function sample(name, label) {
    const target = all('.examples button').find(node => node.textContent === name)
    check(target, 'Missing sample: ' + label)
    click(target, 'Opened ' + label + '.')
    check(target.getAttribute('aria-pressed') === 'true', 'Sample selection was not reflected in navigation.')
  }
  function raw() {
    open('#raw')
    return JSON.parse(get('#json').textContent)
  }
  function status(expected, index = 0) {
    const report = raw().output.reports?.[index]
    check(report, 'No report for bucket ' + index)
    const actual = report.status
    note('Read ' + actual + ' (' + report.diagnosis.code + ') for ' + report.account + '/' + report.currency + '.')
    check(actual === expected, 'Expected ' + expected + ', observed ' + actual + '.')
    check(all('.report .badge')[index]?.classList.contains(actual), 'Displayed status disagrees with the report.')
    check(!get('#export').disabled, 'Valid result cannot be exported.')
    return report
  }
  function rerun(expected, shortcut = false) {
    if (shortcut) {
      note('Pressed Ctrl+Enter to recompute.')
      d.dispatchEvent(new w.KeyboardEvent('keydown', {key:'Enter', ctrlKey:true, bubbles:true}))
    } else click('#run', 'Recomputed the edited ledger.')
    if (expected) return status(expected)
  }
  function invalid() {
    check(get('#export').disabled && all('#reports .error').length, 'Expected an input error with export disabled.')
    note('Observed validation failure and blocked export.')
  }
  function select(batch, credit) {
    open('#proof')
    edit('#proof-batch', batch)
    if (credit) edit('#proof-credit', credit)
  }
  function rule(batch, credit, required) {
    select(batch, credit)
    click(required ? '#require-link' : '#exclude-link', required ? 'Required this pair.' : 'Excluded this pair.')
    const link = raw().input.links?.at(-1)
    check(link?.batch === batch && link.credit === credit && link.required === required, 'Rule differs from selection.')
  }
  async function download(selector) {
    if (selector === '#save-input') open('#raw')
    saved = undefined
    click(selector, 'Requested ' + selector.slice(1) + ' download.')
    check(saved, 'No download was produced by ' + selector)
    return saved.text()
  }
  function file(selector, data) {
    const input = get(selector)
    const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
    const upload = new File([bytes], selector === '#file' ? 'handoff.json' : 'synthetic.csv')
    Object.defineProperty(input, 'files', {configurable:true, value:[upload]})
    for (const type of ['input','change']) input.dispatchEvent(new w.Event(type, {bubbles:true}))
  }
  async function settled() {
    // File reads are asynchronous. Wait for the visible import lock to lift.
    for (let i = 0; i < 20 && get('#import').disabled; i++) await new Promise(resolve => setImmediate(resolve))
    check(!get('#import').disabled, 'Import controls remained locked.')
  }
  async function json(data, accept = true) {
    click('#import', 'Selected a local JSON file.')
    file('#file', typeof data === 'string' ? data : JSON.stringify(data))
    await settled()
    const feedback = get('#feedback')
    const rejected = feedback.classList.contains('error')
    note(rejected ? 'Observed JSON rejection.' : 'Observed JSON import confirmation.')
    check(!feedback.hidden && rejected !== accept, accept ? 'Valid JSON rejected.' : 'Invalid or stale JSON accepted.')
  }
  function csvPanel() {
    if (get('#csv').hidden) click('#csv-toggle', 'Opened the two-file CSV importer.')
  }
  async function csv(left, right, accept = true) {
    csvPanel()
    if (left !== undefined) file('#csv-batches', left)
    if (right !== undefined) file('#csv-credits', right)
    click('#csv-load', 'Submitted the current CSV selection.')
    await settled()
    const rejected = !get('#csv-error').hidden
    note(rejected ? 'Observed CSV rejection.' : 'Observed the CSV panel after import.')
    check(rejected !== accept && get('#csv').hidden === accept, accept ? 'CSV import failed.' : 'Invalid or stale CSV accepted.')
  }
  return {all,get,note,click,edit,cell,sample,raw,status,rerun,invalid,select,rule,download,json,csvPanel,csv,
    finish() { check(!errors.length, 'Page error: ' + errors.join(', ')) },
    close() { w.close() }}
}

const batchCSV = 'id,account,currency,day,gross,refund,fee\r\nB,A,CNY,1,505,2,3\r\n'
const creditCSV = 'id,account,currency,day,amount\r\nC,A,CNY,2,500\r\n'
function single(amount = '500') {
  return {window:3,max_parts:2,budget:50000,
    batches:[{id:'B',account:'A',currency:'CNY',day:1,gross:amount,fee:'0',refund:'0'}],
    credits:[{id:'C',account:'A',currency:'CNY',day:2,amount}]}
}
function many(p) { p.sample('多种解法','equal amounts'); return p.status('ambiguous') }
function partial(p) { p.sample('部分确定','partially fixed assignments'); return p.status('ambiguous') }
function split(p) { p.sample('拆分到账','split deposit'); return p.status('unique') }

// Each policy starts in a new document and advances only after checking the
// observed result. Cases are named by their intended outcome, not by a persona.
const cases = [
  ['W01','Reconcile two net payouts after a corrected fee', p => {
    const first = p.status('unique')
    check(first.expected === '15000' && p.all('.net')[0].textContent === '9,750','Initial net amount is incorrect.')
    p.cell('batches',0,'fee','151')
    check(p.get('#export').disabled && !p.all('.report').length,'A stale result remained after editing the fee.')
    const diff = p.rerun('impossible')
    check(diff.delta === '1','One extra fee unit did not produce a one-unit surplus.')
    p.cell('credits',0,'amount',diff.expected)
    p.rerun('unique')
  }],
  ['W02','Recover a split payment from a narrow settlement window', p => {
    check(split(p).plans[0][0].credits.length === 2,'The deposit split is missing.')
    p.edit('#window',2)
    const late = p.rerun('impossible')
    expectLag(late,3)
    p.click('.jump','Applied the suggested window.')
    p.status('unique')
  }],
  ['W03','Avoid a greedy same-amount pairing by allowing two parts', p => {
    p.sample('贪心陷阱','greedy trap')
    p.status('unique')
    p.edit('#max_parts',1)
    p.rerun('impossible')
    p.edit('#max_parts',2)
    const groups = p.rerun('unique',true).plans[0]
    check(groups.some(g => g.batches.includes('B01') && !g.credits.includes('C01')),'Greedy edge survived the correction.')
  }],
  ['W04','Correct a duplicate bank reference before exporting', async p => {
    p.sample('输入错误','duplicate references')
    p.invalid()
    p.cell('credits',1,'id','C02')
    p.rerun('unique')
    check(JSON.parse(await p.download('#export')).input.credits[1].id === 'C02','Export still contains a duplicate.')
  }],
  ['W05','Resume a stopped search without accepting a partial assignment', p => {
    p.sample('搜索中止','low search budget')
    check(!p.status('limit').plans.length && !p.all('.map').length,'Unfinished search exposed a complete-looking witness.')
    p.edit('#budget',50000)
    p.rerun('unique')
  }],
  ['W06','Resolve two equal credits using an earlier posting date', p => {
    check(many(p).plans.length === 2 && p.all('tr.review').length === 4,'Expected two witnesses and four affected records.')
    p.cell('credits',0,'day',1)
    p.rerun('unique')
    check(!p.all('tr.review').length,'The old ambiguity highlight survived the correction.')
  }],
  ['W07','Restore a missing bank entry without reloading the sample', p => {
    split(p)
    p.click(p.all('#credits .remove')[1],'Removed the second credit.')
    const gap = p.rerun('impossible')
    check(gap.delta === '-4200','The missing posting was not isolated.')
    p.click('#add-credit','Added a replacement credit.')
    p.cell('credits',1,'amount',gap.delta.slice(1))
    p.rerun('unique')
  }],
  ['W08','Check whether widening a window can fix an advance payment', async p => {
    const q = single()
    q.credits[0].day = 0
    await p.json(q)
    const r = p.status('impossible')
    expectLag(r,null)
    check(!p.all('.jump').length,'Early payment was presented as a fixable lag.')
    p.cell('batches',0,'day',0)
    p.rerun('unique')
  }],
  ['W09','Distinguish an unsupported lag from a one-click fix', p => {
    p.sample('超出窗口','late deposit')
    const late = p.status('impossible')
    expectLag(late,4)
    p.cell('credits',0,'day',367)
    const far = p.rerun('impossible')
    expectLag(far,366)
    check(!p.all('.jump').length,'Offered an out-of-range window.')
    p.click('#reset','Restored the original dates.')
    check(p.all('.jump').length === 1,'The supported lag adjustment did not return.')
  }],
  ['W10','Identify a cumulative shortfall despite individually eligible entries', async p => {
    const q = single('70')
    q.window = 1
    q.batches.push({...q.batches[0],id:'D',gross:'30',day:2})
    q.credits[0].amount = '50'
    q.credits.push({...q.credits[0],id:'E',day:3})
    await p.json(q)
    const r = p.status('impossible')
    expectLag(r,2)
    check(r.delta === '0' && p.get('.explain').textContent.includes('20'),'Missing prefix deficit of 20.')
    p.click('.jump','Tried the necessary lower bound.')
    check(p.status('impossible').diagnosis.code !== 'window','The timing explanation did not update after widening.')
  }],
  ['W11','Inspect an alternate witness hidden by identical diagrams', async p => {
    const r = partial(p)
    check(r.stability.filter(m => m === 'variable').length === 3 && p.all('.forced').length === 1,'The two diagrams concealed a variable assignment.')
    const before = await p.download('#export')
    p.click('.another','Expanded a third explanation.')
    const rows = p.all('.alternative-row')
    check(rows.length >= 2 && rows.every(row => row.textContent.includes('5,000')),'The alternate mapping omitted a changed row or included a fixed one.')
    p.click('.another','Collapsed the extra witness.')
    check(p.get('.alternative').hidden && before === await p.download('#export'),'Inspection altered the saved evidence.')
  }],
  ['W12','Confirm one receipt and undo the conditional conclusion', p => {
    many(p)
    p.rule('B01','C01',true)
    p.status('unique')
    check(p.all('.conditional').length,'The conditional conclusion lacks a notice.')
    p.click('#proof-undo','Undid the confirmation.')
    p.status('ambiguous')
    check(!p.raw().input.links,'An empty rules field was retained.')
  }],
  ['W13','Block a contradictory rule for the same pair', p => {
    many(p)
    p.rule('B01','C02',false)
    p.status('unique')
    p.select('B01','C02')
    check(p.get('#require-link').disabled && p.get('#exclude-link').disabled,'A duplicate pair could be submitted.')
    p.click('.rule button','Removed the exclusion before replacing it.')
    p.rule('B01','C02',true)
    p.status('unique')
  }],
  ['W14','Recover from two receipts claiming the same credit', p => {
    partial(p)
    p.rule('B01','C01',true)
    p.rule('B02','C01',true)
    check(p.status('impossible').diagnosis.code === 'evidence','A receipt conflict did not get an evidence diagnosis.')
    p.click(p.all('.rule button')[1],'Removed only the conflicting rule.')
    check(p.status('ambiguous').stability.filter(m=>m==='forced').length === 2,'Removing the second rule lost the first.')
  }],
  ['W15','Rename a linked batch without inheriting a stale rule', p => {
    partial(p)
    p.rule('B01','C01',true)
    p.rule('B02','C03',false)
    p.status('unique')
    p.cell('batches',0,'id','NEW')
    p.cell('batches',2,'id','B01')
    check(p.get('#proof-undo').disabled,'Undo can restore a rule for a reused identifier.')
    p.rerun('ambiguous')
    const links = p.raw().input.links
    check(links.length === 1 && links[0].batch === 'B02','Renaming transferred a stale link or erased an unrelated one.')
  }],
  ['W16','Keep a fee correction while undoing a rule', p => {
    many(p)
    p.rule('B02','C02',true)
    p.cell('batches',0,'fee',99)
    p.click('#proof-undo','Undid only the rule while a fee edit was pending.')
    check(p.status('impossible').delta === '-1' && p.raw().input.batches[0].fee === '99','Rule undo discarded the pending fee edit.')
  }],
  ['W17','Confirm one edge of a merged settlement', p => {
    const g = p.status('unique').plans[0][0]
    p.rule(g.batches[0],g.credits[0],true)
    check(p.status('unique').plans[0][0].batches.length === 2,'Confirming a single edge blocked the remaining batch.')
  }],
  ['W18','Remove a split receipt and release its rule', p => {
    split(p)
    p.rule('B01','C02',true)
    p.status('unique')
    p.click(p.all('#credits .remove')[1],'Deleted the linked posting.')
    p.rerun('impossible')
    check(!p.raw().input.links && !p.all('.rule').length,'Deleted posting still has an active rule.')
  }],
  ['W19','Filter the receipt picker by both account and currency', async p => {
    const q = single()
    q.credits.push({...q.credits[0],id:'D',account:'OTHER'},{...q.credits[0],id:'E',currency:'USD'})
    await p.json(q)
    check(p.all('.report').length === 3,'Independent accounting buckets were combined.')
    p.select('B')
    const options = p.all('#proof-credit option').map(o=>o.value).filter(Boolean)
    check(options.length === 1 && options[0] === 'C','Proof picker allowed cross-account or cross-currency receipts.')
    p.note('Found only the matching CNY receipt.')
  }],
  ['W20','Keep an unproved group distinct from a fixed group', async p => {
    const q = single()
    q.max_parts = 3
    q.batches = [9,1,1,3,2].map((v,i)=>({...q.batches[0],id:'B'+i,gross:String(v),day:[1,2,0,3,3][i]}))
    q.credits = [3,4,2,1,1,5].map((v,i)=>({...q.credits[0],id:'C'+i,amount:String(v),day:[3,3,4,4,3,4][i]}))
    q.links = [{batch:'B0',credit:'C0',required:false}]
    await p.json(q)
    const full = p.status('ambiguous')
    check(full.audit_steps > 0,'The fixture no longer exercises the secondary search.')
    p.edit('#budget',full.steps)
    const cut = p.rerun('ambiguous')
    check(cut.stability.includes('unknown') && p.all('.unknown').length,'Incomplete analysis appeared definitive.')
    p.edit('#budget',full.steps + full.audit_steps)
    check(!p.rerun('ambiguous').stability.includes('unknown'),'Restoring the observed budget failed to complete the audit.')
  }],
  ['W21','Reopen a handed-off report with a stale saved result', async p => {
    many(p)
    p.rule('B02','C01',false)
    const saved = JSON.parse(await p.download('#export'))
    saved.output.reports[0].status = 'impossible'
    split(p)
    await p.json(saved)
    p.status('unique')
    check(p.raw().input.links[0].required === false,'Reopening discarded an exclusion.')
  }],
  ['W22','Restore the imported baseline after local edits', async p => {
    const q = single('8123')
    await p.json(q)
    p.status('unique')
    p.cell('credits',0,'amount','8122')
    p.rerun('impossible')
    p.click('#reset','Restored the imported snapshot.')
    check(p.status('unique').received === '8123','Reset restored a sample instead of the imported amount.')
  }],
  ['W23','Reject a duplicate policy key without replacing reviewed data', async p => {
    many(p)
    p.rule('B01','C01',false)
    const saved = await p.download('#save-input')
    await p.json('{"budget":1,' + saved.slice(1),false)
    check(saved === await p.download('#save-input'),'Rejected JSON damaged the original links.')
  }],
  ['W24','Detect fractional budget text before JavaScript rounds it', async p => {
    const saved = await p.download('#save-input')
    const malformed = JSON.stringify(single()).replace('50000','50000.00000000000001')
    await p.json(malformed,false)
    check(saved === await p.download('#save-input'),'Invalid fractional budget overwrote the prior input.')
    await p.json(single())
    p.status('unique')
  }],
  ['W25','Keep the newer edit when a JSON read is still pending', async p => {
    split(p)
    const loading = p.json(single(),false)
    p.edit('#window',1)
    await loading
    p.rerun('impossible')
    check(p.raw().input.window === 1 && p.raw().input.credits.length === 2,'An outstanding file read replaced newer edits.')
  }],
  ['W26','Avoid a stale success message after adding a batch', async p => {
    await p.json(single())
    p.status('unique')
    const old = p.get('#feedback').textContent
    p.click('#add-batch','Started a second batch after a successful import.')
    check(p.get('#export').disabled,'Previous evidence remained downloadable after adding a row.')
    check(p.get('#feedback').hidden || p.get('#feedback').textContent !== old,'Adding a batch leaves the previous import success banner above the dirty ledger.')
    p.click(p.all('#batches .remove')[1],'Abandoned the unfinished batch.')
    p.rerun('unique')
  }],
  ['W27','Preserve a one-unit difference above the safe integer range', async p => {
    const q = single('9000000000000000')
    q.batches.push({...q.batches[0],id:'D',gross:'9999999999999'})
    q.credits.push({...q.credits[0],id:'E',amount:'9999999999998'})
    await p.json(q)
    const r = p.status('impossible')
    check(r.delta === '-1' && r.expected === '9009999999999999','Aggregate precision lost beyond the safe integer range.')
    p.cell('credits',1,'amount',q.batches[1].gross)
    p.rerun('unique')
  }],
  ['W28','Treat markup-like references as literal ledger text', async p => {
    const q = single()
    q.batches[0].id = '<i>batch</i>'
    q.credits[0].id = 'c&1'
    await p.json(q)
    p.status('unique')
    p.rule(q.batches[0].id,q.credits[0].id,true)
    check(!p.all('.report i, .rule i').length && p.get('.rule').textContent.includes('<i>batch</i>'),'A reference was interpreted as markup.')
  }],
  ['W29','Block a policy value that could wrap to a valid 32-bit integer', p => {
    split(p)
    p.edit('#max_parts','4294967298')
    p.rerun()
    p.invalid()
    p.edit('#max_parts','2')
    p.rerun('unique',true)
  }],
  ['W30','Correct an impossible refund before saving input only', async p => {
    split(p)
    p.cell('batches',0,'refund','12000')
    p.rerun()
    p.invalid()
    p.cell('batches',0,'refund','500')
    p.rerun('unique')
    const clean = JSON.parse(await p.download('#save-input'))
    check(clean.batches[0].refund === '500' && !clean.output,'Input-only handoff contains stale values or solver output.')
  }],
  ['W31','Use both downloaded templates without retyping headers', async p => {
    p.csvPanel()
    const left = await p.download('#template-batches')
    const right = await p.download('#template-credits')
    check(left.startsWith('id,account,currency,day,gross,refund,fee') && right.startsWith('id,account,currency,day,amount'),'Unexpected template headers.')
    await p.csv(left,right)
    check(p.status('unique').plans[0].length === 2 && p.all('#credits tbody tr').length === 3,'The templates did not reproduce the non-greedy case.')
  }],
  ['W32','Supply a missing bank file after the first CSV attempt', async p => {
    await p.csv(batchCSV,undefined,false)
    check(p.get('#csv-error').textContent.includes('银行'),'The missing bank file was not identified.')
    await p.csv(undefined,creditCSV)
    check(p.status('unique').expected === '500','The first file selection was lost during retry.')
  }],
  ['W33','Recover from a reordered bank header without losing a draft', async p => {
    p.cell('batches',0,'refund','105')
    await p.csv(batchCSV,creditCSV.replace('id,account','account,id'),false)
    check(p.all('#batches tbody tr')[0].querySelectorAll('input')[5].value === '105','Bad bank header discarded the pending refund.')
    await p.csv(undefined,creditCSV)
    p.status('unique')
  }],
  ['W34','Retain escaped quotes and commas in a CSV reference', async p => {
    await p.csv(batchCSV.replace('B,A,','"B,""01",A,'),creditCSV)
    check(p.status('unique').plans[0][0].batches[0] === 'B,"01','Quoted batch identifier changed during parsing.')
    const saved = JSON.parse(await p.download('#save-input'))
    check(saved.batches[0].id === 'B,"01','The CSV identifier changed on JSON handoff.')
  }],
  ['W35','Retry a non-UTF-8 CSV with a valid replacement', async p => {
    const before = await p.download('#export')
    await p.csv(new Uint8Array([0xff,0xfe,0x00]),creditCSV,false)
    check(p.get('#csv-error').textContent.includes('UTF-8') && before === await p.download('#export'),'Encoding failure was unclear or changed the prior report.')
    await p.csv(batchCSV,undefined)
    p.status('unique')
  }],
  ['W36','Respect the CSV byte limit before reading oversized input', async p => {
    partial(p)
    await p.csv(batchCSV,new Uint8Array(1048577),false)
    check(p.get('#csv-error').textContent.includes('MiB'),'Oversize file did not trigger a byte-limit explanation.')
    p.status('ambiguous')
    await p.csv(undefined,creditCSV)
    p.status('unique')
  }],
  ['W37','Distinguish the decoded text limit from the file size limit', async p => {
    await p.csv('A'.repeat(524289),creditCSV,false)
    check(p.get('#csv-error').textContent.includes('UTF-16'),'Decoded text length was not reported separately.')
    p.click('#csv-close','Closed the failed import.')
    check(p.get('#csv').hidden && p.get('#csv-toggle').getAttribute('aria-expanded') === 'false','Importer state did not collapse.')
    p.status('unique')
  }],
  ['W38','Apply the edited lag policy to a CSV import', async p => {
    p.csvPanel()
    p.edit('#window',0)
    await p.csv(batchCSV,creditCSV)
    const late = p.status('impossible')
    check(late.diagnosis.code === 'window' && p.raw().input.window === 0,'CSV silently replaced a zero-day window.')
    p.click('.jump','Applied the minimum feasible delay.')
    p.status('unique')
  }],
  ['W39','Retry an interrupted CSV read under the newer budget', async p => {
    const loading = p.csv(batchCSV,creditCSV,false)
    p.edit('#budget',1700)
    await loading
    check(p.get('#budget').value === '1700','CSV read clobbered the changed policy.')
    await p.csv()
    p.status('unique')
    check(p.raw().input.budget === 1700,'Retry reused the outdated budget.')
  }],
  ['W40','Replace a reviewed ledger with CSV rows reusing its IDs', async p => {
    many(p)
    p.rule('B01','C01',false)
    p.status('unique')
    await p.csv(batchCSV.replace('B,A,','B01,A,'),creditCSV.replace('C,A,','C01,A,'))
    p.status('unique')
    check(!p.raw().input.links && !p.all('.rule').length && p.get('#proof-undo').disabled,'Fresh CSV inherited a prior exclusion or undo history.')
  }]
]

export async function run() {
  const html = await readFile(new URL('../../dist/moon-settle.html', import.meta.url), 'utf8')
  const results = []
  for (const [id,task,policy] of cases) {
    const steps = ['Opened the compiled offline ledger in a fresh document.']
    let page, finding = ''
    try {
      page = session(html,steps)
      await policy(page)
      page.finish()
    } catch (error) {
      finding = error.message || String(error)
      steps.push('Stopped at a failed check: ' + finding)
    } finally {
      page?.close()
    }
    results.push({id,task,status:finding ? 'fail' : 'pass',steps,finding})
  }
  return results
}
