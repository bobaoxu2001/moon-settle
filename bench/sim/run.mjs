// One synthetic cohort. This never enrolls people or connects to GitHub.
import assert from 'node:assert/strict';
import {writeFileSync, mkdirSync} from 'node:fs';
const suites = [['web','W',40],['cli','C',30],['developer','D',30]];
const traces = [];
const unique = new Set();
for (const [suite,prefix,size] of suites) {
  const {run} = await import('./' + suite + '.mjs');
  const records = await run();
  assert.equal(records.length, size, suite);
  const expected = new Set(Array.from({length:size},(_,i)=>prefix + String(i+1).padStart(2,'0')));
  for (const item of records) {
    assert.ok(expected.delete(item.id), 'Unexpected or duplicate ID '+item.id);
    assert.ok(typeof item.task==='string' && item.task && !unique.has(item.task), item.task);
    unique.add(item.task);
    assert.ok(['pass','fail'].includes(item.status),item.id);
    assert.ok(Array.isArray(item.steps) && item.steps.every(s=>typeof s==='string' && s.length),item.id);
    assert.equal(typeof item.finding,'string');
    if (item.status==='pass') {
      assert.ok(item.steps.length>=2,item.id);
      assert.equal(item.finding,'',item.id);
    } else {
      assert.ok(item.finding.length,item.id);
      console.log(item.id,item.finding.slice(0,220));
    }
    traces.push(item);
  }
  const passed = records.filter(r=>r.status==='pass').length;
  console.log(suite,passed+'/'+size,'synthetic tasks passed');
}
const dir = new URL('../../dist/',import.meta.url);
mkdirSync(dir,{recursive:true});
const report={kind:'synthetic software QA',human_participants:0,traces};
writeFileSync(new URL('simulation.json',dir),JSON.stringify(report,null,2)+'\n');
const failures=traces.filter(r=>r.status==='fail');
console.log(traces.length,'rule-based simulations,',failures.length,'failures. No human participants.');
if (failures.length) process.exitCode=1;
