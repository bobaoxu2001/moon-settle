// Run only against trusted builds. No user accounts, browser profiles, external
// services or agent-generated reviews are required. See README for limitations.
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const here=fileURLToPath(new URL('../../../',import.meta.url));
const root=resolve(process.argv[2]||here);
const dest=resolve(process.argv[3]||join(here,'dist/agents.json'));
const version=readFileSync(join(root,'moon.mod'),'utf8').match(/^version\s*=\s*"([\d.]+)"/m)[1];
const suites=[['trial','T',200],['editor','W',300],['cli','C',250],['library','D',250]];
const combinations=new Set(), records=[];
const keys='advice goal id profile status steps topic';
for(const [suite,letter,n] of suites) {
  const {run}=await import('./'+suite+'.mjs');
  const rows=await run(root);
  assert.equal(rows.length,n,suite);
  const expected=new Set(Array.from({length:n},(_,i)=>letter+String(i+1).padStart(3,'0')));
  for (const record of rows) {
    const {id,profile,goal,status,topic,steps,advice}=record;
    assert.equal(Object.keys(record).sort().join(' '),keys,id);
    assert.ok(expected.delete(id),id);
    const key=JSON.stringify([profile,goal]);
    assert.ok(!combinations.has(key),'Repeated profile and goal '+key);
    combinations.add(key);
    assert.ok(['ok','friction','blocked'].includes(status),id);
    assert.ok(Array.isArray(steps) && steps.length>=2,'Need evidence for '+id);
    for (const value of [profile,goal,topic,advice,...steps])
      assert.ok(typeof value==='string' && value.trim().length>0,id);
    assert.match(topic,/^[a-z][a-z0-9-]+$/);
    assert.doesNotMatch(JSON.stringify(record),/\/Users\/|\/private\/var\/|\/tmp\/|gh[pousr]_[A-Za-z0-9_]{20,}/);
    records.push(record);
  }
  console.log(version,suite,JSON.stringify(Object.fromEntries(
    ['ok','friction','blocked'].map(k=>[k,rows.filter(r=>r.status===k).length]))));
}
assert.equal(records.length,1000);
records.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
const data={kind:'deterministic synthetic QA',human_participants:0,version,records};
writeFileSync(dest,JSON.stringify(data,null,2)+'\n');
console.log(records.length,'rule-based sessions,',records.reduce((n,x)=>n+x.steps.length,0),'observations');
if(records.some(r=>r.status==='blocked')) process.exitCode=1;
