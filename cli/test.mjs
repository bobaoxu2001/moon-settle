// Exercise the distributed file, outside the checkout and without an npm install.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {closeSync, copyFileSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'moon-settle-test-'));
const app = 'moon-settle.cjs';
const fixture = name => readFileSync(new URL('../examples/' + name, import.meta.url), 'utf8');
const json = fixture('greedy-trap.json');
const request = JSON.parse(json);
const batches = fixture('batches.csv');
const credits = fixture('credits.csv');
const csv = ['--csv', 'batches.csv', 'credits.csv'];
let checks = 0;

function run(args, input, expected, stdout = 'pipe') {
  const child = spawnSync(process.execPath, [app, ...args], {
    cwd:dir, input, env:{}, encoding:'utf8', timeout:10000, maxBuffer:4 * 1024 * 1024,
    stdio:['pipe', stdout, 'pipe'],
  });
  assert.ifError(child.error);
  assert.equal(child.signal, null);
  assert.equal(child.stderr, '');
  assert.equal(child.status, expected, 'Unexpected exit for case ' + (checks+1) + ': ' + child.stdout?.slice(0,120));
  checks++;
  return child.stdout;
}

function invalid(args, input, error) {
  const text = run(args, input, 2);
  assert.doesNotMatch(text, /PRIVATE|ST01|B01|C01|\.csv|\.json|stack/);
  const data = JSON.parse(text);
  assert.equal(data.error, error);
  return data;
}

try {
  copyFileSync(new URL('../dist/' + app, import.meta.url), join(dir, app));
  const code = readFileSync(join(dir,app),'utf8');
  assert.deepEqual([...code.matchAll(/\brequire\(([^)]+)\)/g)].map(m => m[1]), ["'node:util'", "'node:fs'"]);
  assert.ok(!/\b(?:fetch|import|writeFile|writeFileSync|createWriteStream|appendFile)\s*\(/.test(code));
  assert.ok(code.includes('MoonBit core, Copyright') && code.includes('Apache License'));
  writeFileSync(join(dir, 'request.json'), json);
  writeFileSync(join(dir, 'batches.csv'), batches);
  writeFileSync(join(dir, 'credits.csv'), credits);
  writeFileSync(join(dir, 'big.csv'), Buffer.alloc(1048577));
  const before = readdirSync(dir).sort().map(name => readFileSync(join(dir,name)));
  assert.match(run(['--help'], '', 0), /Exit codes/);
  const out = JSON.parse(run([], json, 0));
  assert.equal(out.reports[0].status, 'unique');
  assert.deepEqual(out.reports[0].plans[0].find(x=>x.batches.includes('B01')).credits, ['C02','C03']);
  assert.deepEqual(JSON.parse(run(['request.json'], '', 0)), out);
  const fake = JSON.stringify({input:request, output:{reports:[{status:'impossible'}]}});
  const evidence = run(['--evidence','-'], fake, 0);
  const bundle = JSON.parse(evidence);
  assert.deepEqual(bundle.output, out);
  assert.deepEqual(bundle.input.batches, request.batches);
  assert.deepEqual(JSON.parse(run([], evidence, 0)), out);
  assert.equal(run(['--summary'], json, 0), 'UNIQUE unique=1 ambiguous=0 impossible=0 limit=0\n');
  assert.deepEqual(JSON.parse(run(['--summary-json'],json,0)),
    {status:'unique',counts:{unique:1,ambiguous:0,impossible:0,limit:0}});
  assert.deepEqual(JSON.parse(run([...csv,'--window','3','--max-parts','2','--budget','50000'], '', 0)), out);
  assert.deepEqual(JSON.parse(run(['--csv','-','credits.csv','--max-parts=2'], '\ufeff'+batches.replace(/\r?\n/g,'\r\n'), 0)), out);
  assert.equal(JSON.parse(run([...csv,'--max-parts','1'], '', 1)).reports[0].status, 'impossible');
  assert.equal(JSON.parse(run([...csv,'--budget','1'], '', 1)).reports[0].status, 'limit');
  const partial = JSON.parse(run(['--evidence'], fixture('partial.json'), 1));
  assert.deepEqual(partial.output.reports[0].stability, ['variable','variable','variable','forced']);
  const reviewed = JSON.parse(fixture('reviewed.json'));
  const review = ['--review-pairs'];
  const decision = JSON.parse(run(review, fixture('review-choice.json'), 1));
  assert.equal(decision.counts.total, '4');
  assert.deepEqual(decision.choices[0], {batch:'B01',credit:'C02',confirmed:'2',excluded:'2'});
  assert.deepEqual(decision.choices.find(q=>q.batch==='B02' && q.credit==='C02'),
    {batch:'B02',credit:'C02',confirmed:'1',excluded:'3'});
  const certain = JSON.parse(run(review,JSON.stringify({input:reviewed,output:decision}),0));
  assert.equal(certain.counts.total,'1');
  assert.deepEqual(certain.choices,[]);
  const impossible = JSON.parse(run([...csv,'--max-parts','1',...review],'',1));
  assert.equal(impossible.counts.total,'0');
  assert.deepEqual(impossible.choices,[]);
  assert.equal(invalid(review, json, 'invalid_request').reason,'count_scope');
  assert.equal(invalid([...review,...csv], '', 'invalid_request').reason,'count_scope');
  for (const mode of [['--summary'],['--focus-row','1'],['--summary-json'],['--evidence']]) {
    assert.equal(invalid([...review,...mode], json, 'usage').reason, 'output_mode');
  }
  const replayed = JSON.parse(run(['--evidence'], JSON.stringify({...partial,input:reviewed}), 0));
  assert.deepEqual(replayed.input.links, reviewed.links);
  assert.equal(replayed.output.reports[0].status,'unique');
  invalid([],JSON.stringify({...reviewed,links:[...reviewed.links,reviewed.links[0]]}),'invalid_request');
  const alt = JSON.parse(run(['--focus-row','3'],fixture('partial.json'),1)).reports[0];
  assert.deepEqual(alt.plans[0],partial.output.reports[0].plans[0]);
  assert.ok(alt.diagnosis.batches.includes('B03'));
  invalid(['--focus-row','0'],json,'usage');
  invalid(['--focus-row','256'],json,'invalid_row');
  invalid(['--focus-row','1','--summary'],json,'usage');
  const mixed = structuredClone(request);
  for (const id of ['1','2']) {
    mixed.batches.push({...request.batches[0], id:'X'+id, account:'PRIVATE'});
    mixed.credits.push({...request.credits[0], id:'Y'+id, account:'PRIVATE'});
  }
  const forged = JSON.stringify({input:mixed,output:out});
  assert.equal(run(['--summary'], forged, 1), 'REVIEW unique=1 ambiguous=1 impossible=0 limit=0\n');
  assert.deepEqual(JSON.parse(run(['--summary-json'],forged,1)),
    {status:'review',counts:{unique:1,ambiguous:1,impossible:0,limit:0}});
  for (const flag of [['--summary'],['--evidence'],['--focus-row','1']]) {
    assert.equal(invalid(['--summary-json',...flag],json,'usage').reason,'output_mode');
  }
  assert.deepEqual(invalid([...csv,'--budget','200001'],'','invalid_policy'),
    {error:'invalid_policy',reason:'policy_range',field:'budget',min:1,max:200000});
  assert.equal(invalid(['--summary-json','--window','1'],json,'invalid_policy').reason,'csv_only');
  for (const [field, value, min, max] of [
    ['budget',0,1,200000], ['window',366,0,365], ['max_parts',7,1,6],
  ]) {
    const q = {...request,[field]:value};
    const input = field==='window' ? {input:q,output:{}} : q;
    assert.deepEqual(invalid([],JSON.stringify(input),'invalid_request'),
      {error:'invalid_request',source:'json',reason:'policy_range',field,min,max});
  }
  assert.deepEqual(invalid([],json.replace('"6000"','"6.00"'),'invalid_request'),
    {error:'invalid_request',source:'json',reason:'money_format',section:'batches',row:2,field:'gross'});
  const damaged = structuredClone(request);
  // An identifier can look like a diagnostic. Never extract its values.
  damaged.credits[2].id = damaged.credits[0].id = 'PRIVATE: credits[99].day: day out of range';
  damaged.links = [{batch:damaged.batches[0].id,credit:damaged.credits[0].id,required:true}];
  assert.deepEqual(invalid(['--summary-json'],JSON.stringify({input:damaged,output:{}}),'invalid_request'),
    {error:'invalid_request',source:'json',reason:'duplicate_id',section:'credits',row:3,field:'id'});
  damaged.credits[2].id='C03';
  damaged.credits[2].currency='PRIVATE';
  assert.deepEqual(invalid([],JSON.stringify(damaged),'invalid_request'),
    {error:'invalid_request',source:'json',reason:'currency',section:'credits',row:3,field:'currency'});
  damaged.credits[2].currency='CNY';
  damaged.links[0].credit='PRIVATE';
  assert.deepEqual(invalid([],JSON.stringify(damaged),'invalid_request'),
    {error:'invalid_request',source:'json',reason:'link_credit',section:'links',row:1});
  // A single row named "duplicate id" produces exactly the same bridge
  // text as a genuine repeated ID named "day out of range".
  const awkward = structuredClone(request);
  awkward.batches[1].id='duplicate id';
  awkward.batches[1].currency='usd';
  assert.deepEqual(invalid([],JSON.stringify(awkward),'invalid_request'),
    {error:'invalid_request',source:'json',reason:'currency',section:'batches',row:2,field:'currency'});
  awkward.credits[1].id='duplicate id';
  awkward.credits[1].day=1000001;
  awkward.batches[1].currency='CNY';
  assert.deepEqual(invalid([],JSON.stringify({input:awkward,output:{}}),'invalid_request'),
    {error:'invalid_request',source:'json',reason:'day_range',section:'credits',row:2,field:'day'});
  awkward.credits[0].id=awkward.credits[1].id='day out of range';
  assert.deepEqual(invalid([],JSON.stringify(awkward),'invalid_request'),
    {error:'invalid_request',source:'json',reason:'duplicate_id',section:'credits',row:2,field:'id'});
  const oddBatch = batches.replace('B02,ST01,CNY','"duplicate id: PRIVATE, branch",ST01,usd');
  assert.deepEqual(invalid(['--csv','-','credits.csv'],oddBatch,'invalid_csv'),
    {error:'invalid_csv',source:'batches',reason:'currency',field:'currency',line:3});
  const oddCredit = credits.replace('C02,ST01,CNY,1','"duplicate id",ST01,CNY,1000001').replace(/\r?\n/g,'\r\n');
  assert.deepEqual(invalid(['--csv','batches.csv','-'],oddCredit,'invalid_csv'),
    {error:'invalid_csv',source:'credits',reason:'day_range',field:'day',line:3});
  const sameMessage = oddCredit.replace('C01','day out of range').replace('"duplicate id"','day out of range');
  assert.deepEqual(invalid(['--csv','batches.csv','-'],sameMessage,'invalid_csv'),
    {error:'invalid_csv',source:'credits',reason:'duplicate_id',field:'id',line:3});
  const unicode = json.replaceAll('ST01','店铺-甲');
  assert.equal(JSON.parse(run([], unicode, 0)).reports[0].account, '店铺-甲');
  invalid([], fake.replace('"window":3','"window":3.00000000000000001'), 'invalid_request');
  invalid([], JSON.stringify({input:request,output:out,extra:'PRIVATE'}), 'invalid_request');
  invalid([], json.replace('"window"', '"window":2,"window"'), 'invalid_request');
  invalid([], json.replace('B02','B01').replaceAll('B01','PRIVATE'), 'invalid_request');
  invalid([], Buffer.from([0xc3,0x28]), 'invalid_utf8');
  invalid(['--csv','batches.csv','-'], Buffer.from([0xff]), 'invalid_utf8');
  const row = invalid(['--csv','-','credits.csv'], batches.replace('10000','PRIVATE'), 'invalid_csv');
  assert.equal(row.source, 'batches');
  assert.equal(row.line, 2);
  assert.equal(row.reason,'money_format');
  assert.equal(row.field,'gross');
  assert.equal(invalid(['--csv','batches.csv','-'],credits.replace('C02','"PRIVATE'),'invalid_csv').reason,'quoting');
  invalid(['PRIVATE.json'], '', 'read_failed');
  invalid(['https://PRIVATE.invalid/test.json'], '', 'local_file_required');
  invalid(['.'], '', 'local_file_required');
  invalid(['--csv','-','-'], '', 'usage');
  invalid(['--summary','--summary'], json, 'usage');
  invalid(['--summary','--evidence'], json, 'usage');
  invalid(['--csv','batches.csv'], '', 'usage');
  invalid(['--window','0'], json, 'invalid_policy');
  invalid([...csv,'--window','4294967296'], '', 'invalid_policy');
  invalid([...csv,'--budget','0'], '', 'invalid_policy');
  invalid(['--csv','big.csv','credits.csv'], '', 'too_large');
  const overTextLimit = 'X'.repeat(524289);
  assert.deepEqual(invalid(['--csv','-','credits.csv'],overTextLimit,'invalid_csv'),
    {error:'invalid_csv',source:'batches',reason:'size'});
  assert.deepEqual(invalid(['--csv','batches.csv','-'],overTextLimit,'invalid_csv'),
    {error:'invalid_csv',source:'credits',reason:'size'});
  assert.deepEqual(invalid([],json.padEnd(524289),'invalid_request'),
    {error:'invalid_request',source:'json',reason:'size'});
  invalid([], Buffer.alloc(2097153), 'too_large');
  // Even a unique result must fail closed if stdout cannot be written.
  const readOnly = openSync(join(dir, 'request.json'), 'r');
  try {
    run([], json, 3, readOnly);
  } finally {
    closeSync(readOnly);
  }
  const after = readdirSync(dir).sort().map(name => readFileSync(join(dir,name)));
  assert.ok(before.length === after.length && before.every((bytes,i) => bytes.equals(after[i])), 'CLI wrote a file');
  console.log('CLI passed ' + checks + ' isolated process checks.');
} finally {
  rmSync(dir,{recursive:true,force:true});
}
