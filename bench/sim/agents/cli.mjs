// Deterministic software agents. Each role executes each task in its own
// directory. Observations come from the supplied executable, never a version tag.
import {spawn} from 'node:child_process';
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {isDeepStrictEqual as same} from 'node:util';

const roles = [
  ['门店交接员，优先按物理行定位','从两份本地表格核对','tables'],
  ['夜间任务维护员，要求机器可分流','用标准输入自动处理','pipe'],
  ['审计归档员，重算历史文件','从旧证据恢复并复核','archive'],
  ['共享终端操作员，禁止输出明细','只凭脱敏计数复核','private'],
  ['银行接口联调员，侧重流式导入','用一张表和一条管道测试','stream'],
];
const batchKeys = ['id','account','currency','day','gross','refund','fee'];
const bankKeys = ['id','account','currency','day','amount'];
const encode = JSON.stringify;
const data = v => typeof v === 'string' || Buffer.isBuffer(v) ? v : encode(v);
const info = {account:'SENSITIVE-分店',currency:'USD',day:1};
function ledger(b,c,policy={}) {
  return {window:3,max_parts:2,budget:50000,...policy,
    batches:b.map((v,i)=>({...info,id:'SENSITIVE-B'+i,gross:String(v),refund:'0',fee:'0'})),
    credits:c.map((v,i)=>({...info,id:'SENSITIVE-C'+i,amount:String(v)}))};
}
const pair = () => ledger([103,202,404],[103,202,404]);
const archive = input => ({input,output:{reports:[{status:'SENSITIVE-stale'}]}});
const csv = (rows,keys) => [keys,...rows.map(r=>keys.map(k=>r[k]))].map(r=>r.join(',')).join('\r\n')+'\r\n';
const isCSV = mode => mode==='tables' || mode==='stream';
const expectedCounts = statuses => Object.fromEntries(['unique','ambiguous','impossible','limit']
  .map(s=>[s,statuses.filter(x=>x===s).length]));

// Distinct intake failures, not randomized amounts. Row positions vary with the
// writer, and are checked against the same synthetic master for both versions.
const rowProblems = [
  ['毛额带有小数点','batches','gross','4.04','money_format'],
  ['退款误写成负数','batches','refund','-5','money_format'],
  ['手续费带千位分隔空格','batches','fee','1 200','money_format'],
  ['银行入账有多余前导零','credits','amount','0008','money_format'],
  ['批次日期被导成日期字符串','batches','day','2026-06-01','day_format'],
  ['银行日期为负','credits','day','-1','day_format'],
  ['银行金额被导成科学计数法','credits','amount','3e2','money_format'],
  ['退款超过十六位上限','batches','refund','11111111111111111','money_format'],
  ['手续费带货币符号','batches','fee','$8','money_format'],
  ['全角数字混入毛额','batches','gross','２０','money_format'],
  ['处理商重复发送批次','batches','id','SENSITIVE-B0','duplicate_id'],
  ['银行重复发送到账编号','credits','id','SENSITIVE-C0','duplicate_id'],
  ['批次币种大小写混用','batches','currency','Usd','currency'],
  ['入账币种错误地使用数字代码','credits','currency','840','currency'],
  ['批次账号带隐藏空格','batches','account',' SENSITIVE','identifier'],
  ['入账标识夹有不可见字符','credits','id','SENSITIVE\u200b','identifier'],
  ['零元银行入账','credits','amount','0','amount_range'],
  ['费用导致净额非正','batches','fee','999','net_positive'],
  ['到账日超出日期域','credits','day',1000001,'day_range'],
  ['批次毛额超过单笔货币上限','batches','gross','9000000000000001','amount_range'],
];
const fileProblems = [
  ['导出时漏掉表头','header',s=>s.slice(s.indexOf('\n')+1),1],
  ['银行表多出附言列','columns',s=>s.replace('103\r\n','103,extra\r\n'),2],
  ['银行表有未闭合引号','quoting',s=>s.replace('SENSITIVE-C1','"SENSITIVE-C1'),3],
  ['银行表混入空行','columns',s=>s.replace('SENSITIVE-C2','\r\nSENSITIVE-C2'),4],
  ['导出软件截掉尾列','columns',s=>s.replace(',202\r\n','\r\n'),3],
  ['双引号后被拼接附注','quoting',s=>s.replace('SENSITIVE-C0','"SENSITIVE"tail'),2],
];
const wireProblems = [
  ['证据内容中有重复键','json_syntax',s=>s.replace('"budget":','"budget":2,"budget":')],
  ['请求多了调试字段','request_shape',s=>s.replace('"window":','"SENSITIVE":0,"window":')],
  ['链接遗漏真假条件','link_shape',s=>s.replace('"window":','"links":[{}],"window":')],
  ['凭证引用了缺失的批次','link_batch',s=>s.replace('"window":','"links":[{"batch":"SENSITIVE-X","credit":"SENSITIVE-C0","required":true}],"window":')],
  ['非整数窗口被自动舍入','policy_integer',s=>s.replace('"window":3','"window":3.00000000000001')],
  ['费率表把整数金额导成数值','money_format',s=>s.replace('"fee":"0"','"fee":0')],
];
// Shared invocation errors are exercised across all transports.
const optionProblems = [
  ['拆合数超过上限',['--max-parts','7'],'invalid_policy','policy_range','max_parts',1,6],
  ['预算没有分配',['--budget','0'],'invalid_policy','policy_range','budget',1,200000],
  ['到账窗口超过一年',['--window','366'],'invalid_policy','policy_range','window',0,365],
  ['批处理重复传入开关',['--summary','--summary'],'usage','duplicate_option'],
  ['明细归档与摘要同时启用',['--evidence','--summary'],'usage','output_mode'],
  ['把目标行误认为零起始',['--focus-row','0'],'usage','row_number'],
  ['复核时选择了不存在的行',['--focus-row','7'],'invalid_row','row_range'],
  ['同时从标准输入读取两张表',['--csv','-','-'],'usage','stdin_count'],
];
const ledgers = [
  ['同日到账且扣除费用','unique',()=>{const q=ledger([107],[99],{window:0}); Object.assign(q.batches[0],{refund:'6',fee:'2'});return q;}],
  ['必须拆成三笔的付款','unique',()=>ledger([71],[20,30,21],{max_parts:3})],
  ['必须合并三批的汇款','unique',()=>ledger([3,14,15],[32],{max_parts:3})],
  ['同额互换存在反例','ambiguous',()=>ledger([8,8],[8,8],{max_parts:1})],
  ['一笔固定且三笔可变','ambiguous',()=>ledger([5,5,5,9],[5,5,5,9])],
  ['扣费后短收一分','impossible',()=>ledger([109],[108])],
  ['到账时间早于结算','impossible',()=>{const q=ledger([29],[29]);q.credits[0].day=0;return q;}],
  ['延迟超出原定窗口','impossible',()=>{const q=ledger([40],[40]);q.credits[0].day=5;return q;}],
  ['总额相同但无法对应','impossible',()=>ledger([11,14],[12,13],{max_parts:1})],
  ['搜索只剩一步','limit',()=>ledger([15,30],[45],{budget:1})],
  ['仅有入账缺少平台账单','impossible',()=>ledger([],[11])],
  ['六笔拆分恰好达到边界','unique',()=>ledger([21],[1,2,3,4,5,6],{max_parts:6})],
  ['金额合计超过安全整数','unique',()=>ledger(['9000000000000000','8999999999999999'],['8999999999999999','9000000000000000'])],
  ['两币种缺口相互抵消','impossible impossible',()=>{const q=ledger([28,37],[29,36]);q.batches[1].currency=q.credits[1].currency='EUR';return q;}],
  ['不同分店一组确定一组待复核','unique ambiguous',()=>{const q=ledger([9,7,7],[9,7,7]);q.batches[0].account=q.credits[0].account='SENSITIVE-B';return q;}],
  ['日序阻止局部贪心配对','unique',()=>{const q=ledger([10,6,4],[10,6,4]);q.batches[1].day=q.batches[2].day=2;q.credits[0].day=3;return q;}],
];

function execute(dir,program,args,input) {
  return new Promise((resolve,reject)=>{
    const child = spawn(process.execPath,[program,...args],{cwd:dir,env:{},timeout:15000});
    const chunks=[]; let noisy=false;
    child.stdout.on('data',chunk=>chunks.push(chunk));
    child.stderr.on('data',()=>{noisy=true;});
    child.stdin.on('error',err=>{if(err.code!=='EPIPE') noisy=true;});
    child.on('error',reject);
    child.on('close',exit=>resolve({exit,noisy,text:Buffer.concat(chunks).toString('utf8').trim()}));
    child.stdin.end(input);
  });
}
function ensure(ok,msg) { if (!ok) throw new Error(msg); }
const publicError = /^(usage|invalid_row|invalid_request|invalid_policy|invalid_csv)$/;
const publicReason = new Set([...rowProblems.map(x=>x[4]),...fileProblems.map(x=>x[1]),
  ...wireProblems.map(x=>x[1]),...optionProblems.map(x=>x[3])]);
class Agent {
  constructor(id,role,dir,program) {
    const [profile,preference,mode] = role;
    Object.assign(this,{id,profile,preference,mode,dir,program,steps:[],files:new Map(),status:'ok'});
    mkdirSync(dir);
  }
  file(name,content) {
    const value=Buffer.from(data(content));
    const path='SENSITIVE-'+name;
    writeFileSync(join(this.dir,path),value);
    this.files.set(path,value);
    return path;
  }
  request(q, flags=[], {wire,table,side='credits',forceCSV=false}={}) {
    if(forceCSV || isCSV(this.mode)) {
      let b=csv(q.batches,batchKeys), c=csv(q.credits,bankKeys);
      if(table) c=table(c);
      const pipe = this.mode==='stream' || this.mode==='pipe';
      const left = pipe && side==='batches' ? '-' : this.file('b.csv',b);
      const right = pipe && side==='credits' ? '-' : this.file('c.csv',c);
      return {input:pipe?(left==='-'?b:c):'',args:[...flags,'--csv',left,right,'--window',String(q.window),
        '--max-parts',String(q.max_parts),'--budget',String(q.budget)]};
    }
    const value=data(this.mode==='archive'? archive(q):q);
    const payload=wire ? wire(value) : value;
    return this.mode==='pipe' ? {args:flags,input:payload} :
      {args:[...flags,this.file('ledger.json',payload)],input:''};
  }
  async act(label,call) {
    const {exit,noisy,text}=await execute(this.dir,this.program,call.args,call.input);
    ensure(!noisy && exit!==null,'进程意外终止或写入了标准错误，请检查输入处理。');
    let doc;
    try { doc=JSON.parse(text); } catch { /* text summary/help */ }
    const reports=doc?.reports??doc?.output?.reports;
    let note='文本输出';
    if (doc?.error) {
      note=publicError.test(doc.error)? doc.error : '未识别的错误码';
      if (publicReason.has(doc.reason)) note+='，原因 '+doc.reason;
      if (Number.isInteger(doc.line)) note+='，物理行 '+doc.line;
      if (Number.isInteger(doc.row)) note+='，记录 '+doc.row;
    } else if (doc?.counts) note='结构化计数';
    else if (reports) note='分组报告 '+reports.length+' 份';
    else if (/^(UNIQUE|REVIEW) /.test(text)) note='文本计数';
    this.steps.push(label+'，退出码 '+exit+'，'+note+'。');
    if (exit===2 || call.args.includes('--summary') || call.args.includes('--summary-json')) {
      ensure(!/SENSITIVE|\.json|\.csv|stack|\.cjs/.test(text),'错误或统计输出含有业务标记，请移除原始文本。');
    }
    ensure(readdirSync(this.dir).length===this.files.size && [...this.files].every(([p,v])=>
      readFileSync(join(this.dir,p)).equals(v)),'请避免更改调用方的本地文件。');
    return {doc,reports,text,exit};
  }
  missing(advice) { this.status='friction';this.advice=advice; }
  verify(reply,statuses) {
    const counts=expectedCounts(statuses);
    const pass=counts.unique===statuses.length;
    ensure(reply.exit===(pass?0:1),'退出码与独立预期不符，需暂停后续任务。');
    if(reply.doc?.counts) {
      ensure(same(reply.doc,{status:pass?'unique':'review',counts}),'请只返回经过核对的四类总数和汇总状态。');
    } else if(reply.reports) {
      ensure(same(reply.reports.map(r=>r.status).sort(),[...statuses].sort()),'分组结论与账本的预期不一致。');
    } else {
      const body=Object.entries(counts).map(([key,v])=>key+'='+v).join(' ');
      ensure(reply.text===(pass?'UNIQUE ':'REVIEW ')+body,'文本摘要应仅包含状态和准确的分类计数。');
    }
  }
  async recover(problem) {
    const [title,call,code,reason,where,field]=problem;
    const {doc,exit}=await this.act('检查'+title,call);
    ensure(exit===2 && doc?.error===code,'问题输入未按约定拒绝，请保留原有错误分类。');
    const located=where===undefined || (where.line!==undefined ?
      doc.line===where.line && doc.source===where.source :
      doc.row===where.row && doc.section===where.section);
    const identified=doc.reason===reason && (!field || field(doc));
    const privacy=this.mode==='private';
    const needsRow=this.mode==='tables' || this.mode==='archive';
    const enough=privacy || (needsRow && where ? located : identified);
    if(!enough) {
      this.missing(needsRow && where ? '已拒绝'+title+'，建议附表名和从一开始的行号，便于直接返工。'
        : '已拒绝'+title+'，建议增加可供脚本识别的原因或参数边界，避免逐项重试。');
    }
    const flags=this.mode==='archive'?['--evidence']:privacy || this.mode==='pipe'?['--summary']:[];
    const action = !enough?'缺少定位信息，改从原始快照整份恢复':
      privacy?'确认错误未回显数据，换用已复核输入':needsRow && where?'按返回位置替换损坏记录':'按错误分类重新生成输入';
    const fixed=this.request(pair(),flags);
    const ok=await this.act(action,fixed);
    this.verify(ok,['unique']);
    if(this.mode==='archive') ensure(same(ok.doc.input,pair()),'修正后的证据输入与原始账本不一致。');
    if(!this.advice) this.advice=privacy?'拒绝'+title+'时未回显路径或标识，建议保留。':
      needsRow && where?'可按位置修复'+title+'，建议保留当前行号规则。':'修正'+title+'后通过，建议保留可判读的错误原因。';
  }
  async workflow([title,expected,create]) {
    const q=create(), statuses=expected.split(' ');
    if(this.mode==='pipe') {
      const usage=await this.act('查看是否有机器可读的脱敏摘要',{args:['--help'],input:''});
      ensure(usage.exit===0,'帮助命令未能正常运行。');
      const supported=usage.text.includes('--summary-json');
      const flag=supported?'--summary-json':'--summary';
      const result=await this.act(supported?'读取 JSON 计数':'退回文本计数并逐项核对',this.request(q,[flag]));
      this.verify(result,statuses);
      if(!supported) this.missing('当前需解析空格分隔文本，建议给'+title+'提供仅含分类计数的 JSON 输出。');
      else {
        ensure(result.doc?.counts,'已公布的计数选项未生成 JSON。');
        this.advice='可用分类计数处理'+title+'，建议保持字段稳定。';
      }
      return;
    }
    const flags=this.mode==='archive'?['--evidence']:this.mode==='private'?['--summary']:[];
    const first=await this.act('按当前输入方式初检',this.request(q,flags));
    this.verify(first,statuses);
    if(this.mode==='archive') {
      ensure(same(first.doc?.input,q),'证据重新导入后输入发生变化。');
      const replay=await this.act('复用实际导出的证据，只检查结论',{input:encode(first.doc),args:['--summary']});
      this.verify(replay,statuses);
      this.advice=title+'重算与回放一致，建议保留忽略旧结论的机制。';
    } else if(this.mode==='private') {
      const retry=await this.act(first.exit===0?'换用标准输入交叉验证通过数':'从管道复核待处理分组数',{args:['--summary','-'],input:encode(q)});
      this.verify(retry,statuses);
      ensure(retry.text===first.text,'文件和管道摘要不一致。');
      this.advice=title+'在文件和管道中均未输出业务标识，建议保持默认摘要精简。';
    } else if(first.reports.some(r=>r.status==='ambiguous')) {
      const r=first.reports.find(r=>r.status==='ambiguous');
      const g=r.plans[0][r.stability.indexOf('variable')];
      ensure(g,'有两份方案但无法定位可变组。');
      const n=q.batches.findIndex(b=>b.id===g.batches[0])+1;
      const alt=await this.act('针对可变组检查另一配法',this.request(q,['--focus-row',String(n)]));
      this.verify(alt,statuses);
      const s=alt.reports.find(p=>p.account===r.account && p.currency===r.currency);
      ensure(same(s.plans[0],r.plans[0]) && !s.plans[1].some(h=>same(g,h)),'反例没有更改选中的整组。');
      this.advice=title+'可按行验证替代方案，建议保留行号选择。';
    } else if(first.reports.some(r=>r.status==='limit')) {
      q.budget=50000;
      const rerun=await this.act('遇到预算中断，只提高搜索步数',this.request(q));
      this.verify(rerun,['unique']);
      this.advice='预算耗尽后能单独扩充步数，建议继续把中断与无解分开显示。';
    } else if(first.reports.some(r=>r.diagnosis.min_window>q.window)) {
      q.window=first.reports[0].diagnosis.min_window;
      const rerun=await this.act('按诊断下界另做窗口试算',this.request(q));
      this.verify(rerun,['unique']);
      this.advice='诊断给出的最小窗口可用于试算，建议保留原策略的独立记录。';
    } else {
      const rerun=await this.act(first.exit===0?'改用 JSON 核对通过结论':'用 JSON 检查是否仍需人工复核',{args:['--summary'],input:encode(q)});
      this.verify(rerun,statuses);
      this.advice=title+'的表格与 JSON 结论相同，建议保留跨格式核对方式。';
    }
  }
  async tryTask(i) {
    const csvMode=isCSV(this.mode);
    const flags=this.mode==='private'?['--summary']:this.mode==='archive'?['--evidence']:[];
    const problemCode=csvMode?'invalid_csv':'invalid_request';
    if(i<20) {
      const [title,side,key,bad,reason]=rowProblems[i];
      const q=pair();
      const index=1+((i+roles.findIndex(r=>r[2]===this.mode))%2);
      q[side][index][key]=bad;
      this.goal=this.preference+title;
      this.topic=csvMode?'csv-row':'json-row';
      const where=csvMode?{line:index+2,source:side}:{section:side,row:index+1};
      const field=['money_format','day_format','currency','day_range','duplicate_id'].includes(reason)
        ? d=>d.field===key : null;
      return this.recover([title,this.request(q,flags,{side}),problemCode,reason,where,field]);
    }
    if(i<26) {
      const [title,reason,transform,line]=(csvMode?fileProblems:wireProblems)[i-20];
      this.goal=this.preference+title;
      this.topic=csvMode?'csv-layout':'json-structure';
      const call=this.request(pair(),flags,csvMode?{table:transform}:{wire:transform});
      return this.recover([title,call,problemCode,reason,csvMode?{line,source:'credits'}:undefined]);
    }
    if(i<34) {
      const [title,args,code,reason,key,min,max]=optionProblems[i-26];
      this.goal=this.preference+title;
      this.topic=key?'policy-range':'invocation';
      const call=this.request(pair(),[],{forceCSV:!!key});
      if(key) {
        const pos=call.args.indexOf(args[0]);
        call.args.splice(pos,2,...args);
      } else if(args[0]==='--csv') { call.args=args;call.input=''; }
      else call.args.unshift(...args);
      const field=key?d=>d.field===key && d.min===min && d.max===max:null;
      return this.recover([title,call,code,reason,undefined,field]);
    }
    const task=ledgers[i-34];
    this.goal=this.preference+task[0];
    this.topic={pipe:'summary-json',tables:'local-review',stream:'csv-pipe',archive:'replay',private:'redaction'}[this.mode];
    return this.workflow(task);
  }
  async perform(i) {
    try { await this.tryTask(i); }
    catch(err) {
      this.status='blocked';
      this.advice=err.code || !/^[\u4e00-\u9fff]/.test(err.message)?'调用中断，请复查产物和本地输入通道。':err.message;
      this.steps.push('未通过复核，停止继续处理。');
      if(this.steps.length<2) this.steps.unshift('尝试在隔离环境启动任务。');
    }
    const {id,profile,goal,steps,status,topic,advice}=this;
    return {id,profile,goal,steps,status,topic,advice};
  }
}

export async function run(root) {
  const dir=mkdtempSync(join(tmpdir(),'settle-cli-agents-'));
  try {
    const program=join(dir,'moon-settle.cjs');
    copyFileSync(join(root,'dist','moon-settle.cjs'),program);
    const results=new Array(250);
    let next=0;
    async function worker() {
      while(next<results.length) {
        const n=next++, id='C'+String(n+1).padStart(3,'0');
        const agent=new Agent(id,roles[n%roles.length],join(dir,id),program);
        results[n]=await agent.perform(Math.floor(n/roles.length));
      }
    }
    await Promise.all([worker(),worker(),worker()]);
    return results;
  } finally { rmSync(dir,{recursive:true,force:true}); }
}
