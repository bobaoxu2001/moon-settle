// Scripted offline trials on synthetic ledgers. These are not people or usage metrics.
import {spawnSync} from 'node:child_process';
import {closeSync, copyFileSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {isDeepStrictEqual as same} from 'node:util';

const program = 'moon-settle.cjs';
const stringify = JSON.stringify;
const summary = ['--summary'];
const evidence = ['--evidence'];
const focus = n => ['--focus-row', String(n)];
const common = {account:'Outlet', currency:'USD', day:1};
const link = (batch, credit, required=true) => ({batch,credit,required});
const ledger = (left, right, policy={}) => ({
  window:3, max_parts:2, budget:50000, ...policy,
  batches:left.map((v,i) => ({...common,id:'B'+(i+1),gross:String(v),refund:'0',fee:'0'})),
  credits:right.map((v,i) => ({...common,id:'C'+(i+1),amount:String(v)})),
});
const batchHeader = 'id,account,currency,day,gross,refund,fee\n';
const bankHeader = 'id,account,currency,day,amount\n';
const group = (plan, id) => plan.find(g => g.batches.includes(id));
const raw = value => typeof value === 'string' || Buffer.isBuffer(value) ? value : stringify(value);
const expect = (truth, reason) => { if (!truth) throw new Error(reason); };

// Every action gets a new process. Only the trial controls which files, facts or
// reports persist. Do not copy stderr, paths, ledger values or IDs into traces.
function session(dir, steps) {
  const files = new Map();
  copyFileSync(new URL('../../dist/' + program, import.meta.url), join(dir,program));
  files.set(program, readFileSync(join(dir,program)));
  function save(name, value) {
    const data = Buffer.from(raw(value));
    files.set(name, data);
    writeFileSync(join(dir,name), data);
    return name;
  }
  function invoke(action, data, args=[], fd='pipe') {
    const child = spawnSync(process.execPath, [program, ...args], {
      cwd:dir, env:{}, input:raw(data), encoding:'utf8', stdio:['pipe',fd,'pipe'],
      timeout:12000, maxBuffer:4*1024*1024,
    });
    const exit = child.status;
    const text = child.stdout?.trim() ?? '';
    let doc;
    try { doc = JSON.parse(text); } catch { /* summary, help, or closed output */ }
    const reports = doc?.reports ?? doc?.output?.reports;
    const note = reports?.map(r => {
      if (r.status === 'ambiguous') {
        const count = label => r.stability.filter(s=>s===label).length;
        return 'ambiguous (' + count('forced') + ' forced, ' + count('variable') +
          ' variable, ' + count('unknown') + ' unknown)';
      }
      if (r.status === 'unique') return 'unique (' + r.plans[0].length + ' groups)';
      if (r.status === 'limit') return 'limit at ' + r.steps + ' steps';
      const lag = r.diagnosis?.min_window;
      return r.status + '/' + r.diagnosis?.code + (lag == null ? '' : ' (minimum ' + lag + ' days)');
    }).join(', ') ?? (doc?.error
      ? doc.error + (doc.line ? ' at line ' + doc.line : '')
      : /^(UNIQUE|REVIEW) unique=\d+ ambiguous=\d+ impossible=\d+ limit=\d+$/.test(text)
        ? text : text ? 'text' : 'no output');
    steps.push(action + ' -> exit ' + exit + ', ' + note + '.');
    expect(!child.error && !child.signal, 'CLI process failed or exceeded the time limit.');
    expect(child.stderr === '', 'Unexpected diagnostic output on stderr.');
    if (reports) {
      expect(reports.length && exit === (reports.every(r => r.status === 'unique') ? 0 : 1),
        'Exit code disagrees with the individual decisions.');
      for (const report of reports) {
        const {plans,stability,status} = report;
        expect(plans.length === ({unique:1,ambiguous:2,limit:0,impossible:0})[status],
          'Wrong number of plans for ' + status + '.');
        expect(stability.length === (plans[0]?.length ?? 0), 'Group stability is misaligned.');
      }
    }
    return {exit, text, doc, reports};
  }
  function reject(action, data, args, expected) {
    const {exit,doc,text} = invoke(action,data,args);
    expect(exit === 2 && doc?.error === expected, 'Expected a safe ' + expected + ' error.');
    expect(!/SENSITIVE|Outlet|stack|\.json|\.csv/.test(text), 'Error leaked a path or a synthetic marker.');
    return doc;
  }
  function check(action, data, status, args=[]) {
    const {reports} = invoke(action,data,args);
    expect(reports?.length === 1 && reports[0].status === status, 'Expected one ' + status + ' decision.');
    return reports[0];
  }
  function verifyFiles() {
    expect(files.size === readdirSync(dir).length && [...files].every(([name, data]) =>
      readFileSync(join(dir,name)).equals(data)), 'CLI changed the local working files.');
  }
  return {invoke,reject,check,save,verifyFiles,dir};
}

export async function run() {
  const results = [];
  function trial(id, task, act) {
    const steps = [];
    const dir = mkdtempSync(join(tmpdir(),'moon-cli-' + id + '-'));
    let finding = '';
    try {
      const state = session(dir,steps);
      act(state);
      state.verifyFiles();
      expect(steps.length >= 2, 'Trial ended without a follow-up action.');
    } catch (error) {
      finding = error.code ? 'Local process or fixture error (' + error.code + ').' : error.message;
      steps.push('Stopped after checking the result. ' + finding);
      if (steps.length < 2) steps.unshift('Attempted isolated setup.');
    } finally {
      rmSync(dir,{force:true,recursive:true});
    }
    results.push({id,task,status:finding ? 'fail' : 'pass',steps,finding});
  }

  // Intake and amount checks.
  trial('C01','Discover private summary mode for a same-day settlement',({invoke}) => {
    const help = invoke('Read local usage','',['--help']);
    const flag = help.text.match(/--summary/)?.[0];
    expect(help.exit === 0 && flag, 'Help did not advertise a summary mode.');
    const q = ledger([127],[99],{window:0});
    Object.assign(q.batches[0],{refund:'21',fee:'7',account:'SENSITIVE'});
    q.credits[0].account = 'SENSITIVE';
    const result = invoke('Check the net amount without printing IDs',q,[flag]);
    expect(result.exit === 0 && result.text === 'UNIQUE unique=1 ambiguous=0 impossible=0 limit=0',
      'Summary failed to report just the counts.');
  });

  trial('C02','Recover an omitted second payment from the shortfall',({check}) => {
    const q = ledger([409],[390]);
    const r = check('Recalculate a stale approval',{input:q,output:{reports:[{status:'unique'}]}},'impossible');
    const later = {...common,id:'Supplement',day:3,amount:'19'};
    expect(r.diagnosis.code === 'delta' && -BigInt(r.delta) === BigInt(later.amount),
      'Shortfall does not agree with the supplemental credit.');
    q.credits.push(later);
    const fixed = check('Attach the matching supplemental credit',q,'unique');
    expect(fixed.plans[0][0].credits.length === 2, 'Split omitted a credit.');
  });

  trial('C03','Reopen a header-only bank file after a delayed export',({save,check}) => {
    const args = ['--csv',save('b.csv',batchHeader+'B,Outlet,USD,5,86,1,2\n'),'-'];
    const missing = check('Import the empty bank export',bankHeader,'impossible',args);
    expect(missing.received === '0' && missing.expected === '83','Empty bank file lost the amount due.');
    check('Load the later export for the outstanding balance',bankHeader+'C,Outlet,USD,6,83\n','unique',args);
  });

  trial('C04','Verify aggregate precision above the JS safe integer limit',({invoke,check}) => {
    const q = ledger(['9000000000000000','8999999999999999'],['8999999999999999','8999999999999999']);
    q.batches[0].fee = '1';
    const {doc,reports} = invoke('Export two equal high-value payouts',q,evidence);
    expect(reports?.[0].expected === '17999999999999998' && reports[0].status === 'ambiguous',
      'A large string total was rounded or altered.');
    doc.input.links = [link('B1','C2')];
    const result = check('Apply the first receipt to the exported input',doc,'unique');
    expect(result.received === reports[0].expected, 'Evidence round-trip lost minor units.');
  });

  trial('C05','Prevent offsetting discrepancies from crossing currencies',({invoke}) => {
    const q = ledger([171,72],[172,71]);
    q.batches[1].currency = q.credits[1].currency = 'EUR';
    const result = invoke('Screen a globally balanced journal',q,summary);
    expect(result.exit === 1 && result.text.includes('impossible=2'), 'Cross-currency balance masked discrepancies.');
    const {reports} = invoke('Inspect both flagged currency balances',q);
    expect(reports?.find(r=>r.currency==='EUR')?.delta === '-1' && reports.find(r=>r.currency==='USD')?.delta === '1',
      'Expected opposite one-unit discrepancies.');
  });

  // Each policy experiment starts with an observed classification.
  trial('C06','Find the inclusive boundary for a six-way split',({check}) => {
    const q = ledger([21],[1,2,3,4,5,6],{max_parts:5});
    const first = check('Try the five-credit limit',q,'impossible');
    expect(first.delta === '0' && first.diagnosis.code !== 'window','The balanced split was rejected for timing.');
    q.max_parts = q.credits.length;
    const r = check('Permit one part for every observed credit',q,'unique');
    expect(r.plans[0][0].credits.length === 6,'A six-part split was incomplete.');
  });

  trial('C07','Allow a merge only after a budget cutoff is resolved',({check}) => {
    const q = ledger([13,17,19],[49],{max_parts:3,budget:1});
    const r = check('Probe under one step',q,'limit');
    expect(r.diagnosis.code === 'budget' && r.steps === q.budget,'Cutoff was reported as conclusive.');
    q.budget = r.steps * 1000;
    const next = check('Raise only the exhausted search budget',q,'unique');
    expect(next.plans[0][0].batches.length === 3,'Merge did not cover the three payouts.');
  });

  trial('C08','Use the diagnostic lower bound for an annual lag',({check}) => {
    const q = ledger([42],[42],{window:364});
    q.credits[0].day = 366;
    const r = check('Inspect the missed annual credit',q,'impossible');
    const min = r.diagnosis.min_window;
    expect(min === 365,'Expected numeric lag 365, received ' + stringify(min) + '.');
    check('Retry at the reported inclusive lag',{...q,window:min},'unique');
  });

  trial('C09','Escalate a posting delay beyond the permitted window',({check,reject}) => {
    const q = ledger([15],[15],{window:365});
    q.credits[0].day = 367;
    const r = check('Check the maximum permitted lag',q,'impossible');
    expect(r.diagnosis.min_window === 366,'Expected numeric lag 366, received ' + stringify(r.diagnosis.min_window) + '.');
    const err = reject('Check whether the suggested lag is admissible',{...q,window:r.diagnosis.min_window},[],'invalid_request');
    if (err.source === 'json') check('Preserve the original unresolved journal',q,'impossible',evidence);
  });

  trial('C10','Keep pre-settlement credits on hold when widening cannot help',({check}) => {
    const q = ledger([31],[31],{window:0});
    q.batches[0].day = 2;
    const r = check('Investigate a credit dated before release',q,'impossible');
    expect(r.diagnosis.code === 'window' && r.diagnosis.min_window === null,'Early credit received a misleading repair.');
    const later = check('Confirm the hold even at the maximum lag',{...q,window:365},'impossible');
    expect(later.diagnosis.min_window === null,'Larger lag incorrectly repaired an early credit.');
  });

  trial('C11','Distinguish next-day matching from an extended payout window',({check}) => {
    const q = ledger([90,90],[90,90],{window:2,max_parts:1});
    q.batches[1].day = q.credits[0].day = 2;
    q.credits[1].day = 3;
    const open = check('Compare interchangeable late deposits',q,'ambiguous');
    expect(open.diagnosis.batches.length === 2,'Unclear which payouts can swap.');
    const strict = check('Narrow to next-day settlement',{...q,window:1},'unique');
    expect(group(strict.plans[0],'B1').credits[0] === 'C1','Tightened lag selected a late deposit.');
  });

  // Review and targeting. The simulated receipts below are fixed in advance.
  trial('C12','Challenge an apparently stable matching after row reordering',({check}) => {
    const q = ledger([7,7,7,29],[7,7,7,29]);
    q.batches.reverse();
    const r = check('Compare the initial pair of witnesses',q,'ambiguous');
    const agreed = r.plans[0].find((g,i)=>r.stability[i]==='variable' && same(g,group(r.plans[1],g.batches[0])));
    expect(agreed,'No shared variable group was available to challenge.');
    const id = agreed.batches[0];
    const row = 1 + q.batches.findIndex(b=>b.id===id);
    const alt = check('Focus on the agreed group by original input position',q,'ambiguous',focus(row));
    expect(same(alt.plans[0],r.plans[0]) && !same(agreed,group(alt.plans[1],id)),'Focus targeted sorted order or failed to change the requested group.');
  });

  trial('C13','Locate a fixed payout after a reviewer enters the CSV header offset',({save,reject,check}) => {
    const args = ['--csv',save('batch.csv',batchHeader+'X,A,USD,0,9,0,0\nY,A,USD,0,9,0,0\nZ,A,USD,0,19,0,0\n'),'-'];
    const bank = bankHeader+'J,A,USD,0,9\nK,A,USD,0,9\nL,A,USD,0,19\n';
    reject('Count the CSV header as a payout',bank,[...args,...focus(4)],'invalid_row');
    const r = check('Exclude the header and inspect the last payout',bank,'ambiguous',[...args,...focus(3)]);
    expect(same(group(r.plans[0],'Z'),group(r.plans[1],'Z')) && r.stability.includes('forced'),'A fixed payout changed under focus.');
  });

  trial('C14','Require one split edge without freezing its other members',({check}) => {
    const q = ledger([10,10],[4,6,4,6],{links:[link('B1','C1')]});
    const r = check('Follow the first split receipt',q,'ambiguous',focus(1));
    expect(r.plans.every(p=>group(p,'B1').credits.includes('C1')) && r.stability.every(s=>s==='variable'),
      'Required edge did not persist across variable groups.');
    q.links.push(link('B1','C2'));
    const done = check('Include an independent second receipt',q,'unique');
    expect(group(done.plans[0],'B1').credits.includes('C2'),'Second required edge was ignored.');
  });

  trial('C15','Verify that a revoked exclusion reopens merge alternatives',({invoke,check}) => {
    const q = ledger([12,8,12,8],[20,20],{links:[link('B1','C1'),link('B2','C2',false)]});
    const {doc,exit} = invoke('Save both merge receipts',q,evidence);
    expect(exit===0 && same(doc?.input.links,q.links),'Merge facts failed to survive export.');
    doc.input.links = doc.input.links.filter(f=>f.required);
    const r = check('Remove the revoked exclusion and reload',doc,'ambiguous');
    expect(r.plans.every(p=>group(p,'B1').credits.includes('C1')),'Retained receipt was lost on replay.');
  });

  trial('C16','Separate contradictory receipt entries from incompatible facts',({reject,check}) => {
    const q = ledger([55,55],[55,55],{links:[link('B1','C1'),link('B1','C1',false)]});
    reject('Submit opposite instructions for one edge',q,[],'invalid_request');
    q.links[1] = link('B1','C2');
    const r = check('Check distinct but incompatible receipts',q,'impossible');
    expect(r.diagnosis.code === 'evidence','Valid conflicting facts were not flagged for evidence review.');
  });

  trial('C17','Identify a foreign receipt before releasing an account pair',({reject,invoke}) => {
    const q = ledger([200,200],[200,200],{links:[link('B1','C2')]});
    q.batches[1].account = q.credits[1].account = 'Another';
    const issue = reject('Try a misfiled cross-account reference',q,evidence,'invalid_request');
    expect(issue.source==='json','Missing source for a cross-account reference.');
    q.links = [link('B1','C1')];
    const {exit,reports} = invoke('Correct the reference from its account record',q);
    expect(exit===0 && reports?.length===2 && new Set(reports.map(r=>r.account)).size===2,
      'Independent accounts were combined or still rejected.');
  });

  trial('C18','Keep a focused challenge local to the selected account',({invoke}) => {
    const q = ledger([11,11,11,11,11,11],[11,11,11,11,11,11],{max_parts:1});
    for (const rows of [q.batches,q.credits]) {
      for (const i of [0,2,4]) rows[i].account = 'Other';
    }
    const {reports} = invoke('Inspect two interleaved ambiguous journals',q);
    expect(reports?.length===2 && reports.every(r=>r.status==='ambiguous'),'Expected two ambiguous account journals.');
    const r = reports.find(r=>r.account==='Other');
    const g = r.plans[0].find(g=>same(g,group(r.plans[1],g.batches[0])));
    expect(g,'No agreed group was found in the selected journal.');
    const row = q.batches.findIndex(b=>b.id===g.batches[0])+1;
    const after = invoke('Target the shared group across interleaved rows',q,focus(row)).reports;
    expect(same(after.find(a=>a.account==='Outlet'),reports.find(a=>a.account==='Outlet')),
      'Focusing one account changed another report.');
    expect(!same(g,group(after.find(a=>a.account==='Other').plans[1],g.batches[0])),'The chosen account did not show a counterexample.');
  });

  // Recover from malformed or incomplete imports without leaking the offending value.
  trial('C19','Repair a quoted CSV record by the reported physical line',({save,reject,check}) => {
    const args = ['--csv','-',save('bank.csv',bankHeader+'D,A,USD,0,8\nE,A,USD,1,5\n')];
    const rows = [batchHeader.trim(),'P,A,USD,0,8,0,0','"SENSITIVE,A,USD,1,5,0,0'];
    const issue = reject('Import a damaged quoted field',rows.join('\r\n'),args,'invalid_csv');
    expect(issue.source==='batches' && issue.line===3,'CSV error did not locate the malformed record.');
    rows[issue.line-1] = '"P""2,branch",A,USD,1,5,0,0';
    const r = check('Replace just the flagged line from the export',rows.join('\r\n'),'unique',args);
    expect(group(r.plans[0],'P"2,branch'),'Quoted comma or quote was lost during repair.');
  });

  trial('C20','Recover Unicode credit references after a broken byte sequence',({save,reject,invoke}) => {
    const args = ['--csv',save('u.csv','\ufeff'+batchHeader+'支出,分店,CNY,7,63,0,0\n'),'-'];
    const bad = Buffer.concat([Buffer.from(bankHeader+'SENSITIVE'),Buffer.from([0xf0,0x9f])]);
    const issue = reject('Read a bank file cut inside a UTF-8 character',bad,args,'invalid_utf8');
    expect(issue.source==='credits','Bad bytes were attributed to the wrong table.');
    const {doc,exit} = invoke('Request a fresh UTF-8 export for that table','\ufeff'+bankHeader+'入账🧾,分店,CNY,8,63\r\n',[...args,...evidence]);
    expect(exit===0 && doc?.input.credits[0].id==='入账🧾','Unicode credit ID changed on reimport.');
  });

  trial('C21','Detect duplicate JSON fields even when one name is escaped',({reject,check}) => {
    const q = ledger([48],[48]);
    const bad = stringify(q).replace('"budget":','"bud\\u0067et":1,"budget":');
    const issue = reject('Read a policy with two equivalent key spellings',bad,[],'invalid_request');
    expect(issue.source==='json','Duplicate-key rejection lacked the input source.');
    check('Use the unambiguous policy from the original register',q,'unique');
  });

  trial('C22','Reject a monetary JSON number before recovering the original digits',({reject,check}) => {
    const q = ledger([150],[150]);
    const original = q.credits[0].amount;
    q.credits[0].amount = Number(original);
    reject('Import the spreadsheet-coerced credit',q,summary,'invalid_request');
    q.credits[0].amount = original;
    const r = check('Restore the source string without a numeric conversion',q,'unique');
    expect(r.received===original,'Canonical amount changed in transit.');
  });

  trial('C23','Replace an excessively padded saved report with its request',({save,reject,check}) => {
    const q = ledger([78],[78]);
    const filename = save('SENSITIVE.json',{input:q,output:{padding:' '.repeat(2097152)}});
    const issue = reject('Read the oversized archive','',[filename],'too_large');
    expect(issue.source==='json','Size error did not identify JSON.');
    check('Recover only the original request from the register',q,'unique',['-']);
  });

  trial('C24','Exclude an export footer at the combined row boundary',({save,reject,invoke}) => {
    const left = Array.from({length:128},(_,i)=>'P'+i+',A,USD,0,'+(i+1)+',0,0');
    const right = Array.from({length:128},(_,i)=>'D'+i+',A,USD,0,'+(i+1));
    const args = ['--csv',save('left.csv',batchHeader+left.join('\n')),'-','--max-parts=1','--window=0'];
    right.push('TOTAL,A,USD,0,8256');
    const issue = reject('Import 256 entries plus the report total',bankHeader+right.join('\n'),args,'invalid_csv');
    expect(issue.source==='credits' && right[issue.line-2]?.startsWith('TOTAL,'),'Combined cap did not identify the first excess row.');
    right.splice(issue.line-2,1);
    const {exit,reports} = invoke('Exclude the verified footer and retain all entries',bankHeader+right.join('\n'),args);
    expect(exit===0 && reports[0].plans[0].length===128 && reports[0].expected==='8256',
      'Boundary import silently dropped a row or changed the total.');
  });

  // Shell workflow recovery, including redirection failures.
  trial('C25','Switch from invalid CSV overrides to an explicit JSON policy',({reject,check}) => {
    const q = ledger([75],[75]);
    q.credits[0].day = 5;
    reject('Try to override JSON with a CSV-only option',q,['--window=4'],'invalid_policy');
    const old = check('Reopen the unchanged embedded policy',q,'impossible');
    expect(old.diagnosis.min_window===4,'Expected numeric lag 4, received ' + stringify(old.diagnosis.min_window) + '.');
    check('Run a separate policy scenario at the observed lag',{...q,window:old.diagnosis.min_window},'unique');
  });

  trial('C26','Resolve two stdin claims without swapping the CSV tables',({save,reject,check}) => {
    const batches = batchHeader+'P,A,USD,0,119,12,7';
    const bank = bankHeader+'R,A,USD,0,100';
    reject('Designate both input channels as stdin','',['--csv','-','-'],'usage');
    const path = save('bank export.csv',bank);
    const r = check('Pass a local bank path and stream the payouts',batches,'unique',['--csv','-',path]);
    expect(r.expected==='100','CSV adapter swapped tables or lost deductions.');
  });

  trial('C27','Recover a dash-prefixed JSON filename using the option terminator',({save,reject,check}) => {
    const path = save('--SENSITIVE.json',ledger([33],[33]));
    reject('Attempt an option-like report filename','',[path],'usage');
    check('Disambiguate the file argument explicitly','','unique',['--',path]);
  });

  trial('C28','Separate a private summary from a targeted counterexample',({reject,invoke,check}) => {
    const q = ledger([1,1,3,4],[1,2,3,3]);
    reject('Ask for private and detailed output together',q,[...summary,...focus(1)],'usage');
    const status = invoke('Screen the register without details',q,summary);
    expect(status.exit===1 && status.text.includes('ambiguous=1'),'Private screening failed to request review.');
    const r = check('Measure search and follow-up audit separately',q,'ambiguous');
    const fixed = r.stability.indexOf('forced');
    expect(fixed >= 0 && r.audit_steps>0,'The fixed merge lacked an audit.');
    const limited = check('Cap the run at the observed search cost',{...q,budget:r.steps},'ambiguous');
    expect(limited.stability[fixed]==='unknown' && same(limited.plans,r.plans),
      'Agreement of two witnesses became certainty without the audit.');
    const target = limited.stability.indexOf('variable');
    expect(target>=0,'A known alternative was lost under the tighter audit budget.');
    const id = limited.plans[0][target].batches[0];
    const row = 1+q.batches.findIndex(b=>b.id===id);
    const audited = check('Restore the audit budget and focus a variable group',
      {...q,budget:r.steps+r.audit_steps},'ambiguous',focus(row));
    expect(audited.stability[fixed]==='forced' && !same(group(audited.plans[0],id),group(audited.plans[1],id)),
      'Restoring the full budget did not restore the proof and counterexample.');
  });

  trial('C29','Handle a failed output sink without accepting a lost approval',({save,dir,invoke,check}) => {
    const path = save('source.json',ledger([36,44],[80]));
    const readOnly = openSync(join(dir,path),'r');
    try {
      const result = invoke('Direct the decision to a read-only descriptor','',[path],readOnly);
      expect(result.exit===3,'Unwritable output was treated as a successful decision.');
    } finally {
      closeSync(readOnly);
    }
    check('Retry the untouched source with a writable pipe','','unique',[path]);
  });

  trial('C30','Reconcile a mixed journal without letting one approval hide unresolved groups',({invoke}) => {
    const q = ledger([1,5,5,9],[1,5,5,8]);
    for (const side of [q.batches,q.credits]) {
      side[0].account = 'Settled';
      side[3].account = 'Short';
    }
    const {exit,text} = invoke('Screen three independent registers',q,summary);
    expect(exit===1 && text==='REVIEW unique=1 ambiguous=1 impossible=1 limit=0','Mixed summary concealed a non-unique account.');
    const {doc,reports} = invoke('Export the flagged partitions for local review',q,evidence);
    const uncertain = reports.find(r=>r.status==='ambiguous');
    expect(uncertain?.account==='Outlet' && reports.find(r=>r.account==='Short')?.delta==='-1','Wrong partition selected for investigation.');
    doc.input.links = [link('B2','C2')];
    const replay = invoke('Add the verified edge and keep the short account on hold',doc,summary);
    expect(replay.exit===1 && replay.text==='REVIEW unique=2 ambiguous=0 impossible=1 limit=0',
      'Resolving one ambiguity released a different unresolved balance.');
  });
  return results;
}
