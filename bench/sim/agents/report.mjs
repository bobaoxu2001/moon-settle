// Join by stable goal and role, never by position alone. Output stays local.
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
function load(file) {
  const r=JSON.parse(readFileSync(file,'utf8'));
  assert.equal(r.kind,'deterministic synthetic QA');
  assert.equal(r.human_participants,0);
  assert.equal(r.records.length,1000);
  assert.equal(new Set(r.records.map(d=>d.id)).size,1000);
  return r;
}
const before=load(process.argv[2]||'dist/agents-040.json');
const after=load(process.argv[3]||'dist/agents.json');
const byId=new Map(after.records.map(x=>[x.id,x]));
const rows=before.records.map(({id,profile,goal,...old})=>{
  const next=byId.get(id);
  assert.equal(next.profile,profile,id);
  assert.equal(next.goal,goal,id);
  const {status,steps,topic,advice}=next;
  return {id,profile,goal,old,now:{status,steps,topic,advice}};
});
const report={kind:before.kind,human_participants:0,before:before.version,after:after.version,rows};
const data=JSON.stringify(report).replaceAll('<','\\u003c').replaceAll('>','\\u003e').replaceAll('&','\\u0026');
const template=readFileSync(new URL('./report.html.in',import.meta.url),'utf8');
const marker='/*__REPORT__*/';
assert.equal(template.split(marker).length,2);
writeFileSync('dist/feedback.html',template.replace(marker,()=>data));
for (const [pair,list] of Object.entries(Object.groupBy(rows,r=>r.old.status+' -> '+r.now.status))) {
  console.log(pair,list.length);
}
console.log('Original suggestions, distinct wording:',new Set(rows.map(x=>x.old.advice)).size);
console.log('Original friction topics:',new Set(rows.filter(x=>x.old.status==='friction').map(x=>x.old.topic)).size);
