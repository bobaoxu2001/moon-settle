// Deterministic integration trials, not people. Each run uses an isolated
// workspace and the public API in the module archive under test.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync} from 'node:fs';
import {createRequire} from 'node:module';
import {homedir, tmpdir} from 'node:os';
import {delimiter, join} from 'node:path';

const read = file => readFileSync(file, 'utf8');
const tool = (cwd, cmd, ...args) => execFileSync(cmd, args, {
  cwd, timeout: 60000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  env: {...process.env, PATH: process.env.PATH + delimiter + join(homedir(), '.moon', 'bin')},
}).trim();

// The same discovery rules apply to every build. A reference to an API in
// prose is enough for some workflows. Copy-and-run workflows need working code.
const recipes = {
  csv: ['CSV 转请求并求解', ['@csv.read_csv(', '@settle.reconcile_json(']],
  replay: ['从存档重算', ['@settle.read_request(', '@settle.reconcile_json(']],
  partitions: ['拼接多分区方案验算', ['@settle.verify_plan(', '.plans[', '.append(']],
  focus: ['带凭证指定反例', ['@settle.reconcile(', 'links', 'focus', '@settle.verify_plan(']],
};

function examples(pkg, dev, out) {
  const index = read(join(pkg, 'README.md'));
  const pages = [index];
  for (const [, path] of index.matchAll(/\]\((?:\.\/)?(docs\/[\w-]+\.md)(?:#[^)]*)?\)/g)) {
    try { pages.push(read(join(pkg, path))); }
    catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
  const examples = [...pages.join('\n').matchAll(/^`{3}(?:mbt|moonbit)\r?\n([\s\S]+?)^`{3}/gm)]
    .map(m => m[1]).filter(code => /fn\s+main\b/.test(code));
  const evidence = {};
  for (const [kind, [, terms]] of Object.entries(recipes)) {
    const source = examples.find(s => terms.every(term => s.includes(term)));
    if (!source) { evidence[kind] = '未检索到可直接运行的完整示例'; continue; }
    const name = 'demo_' + kind;
    mkdirSync(join(dev, name));
    const csv = source.includes('@csv.') ? '"bobaoxu2001/moon-settle/csv" @csv,' : '';
    const json = source.includes('@json.') ? '"moonbitlang/core/json",' : '';
    writeFileSync(join(dev, name, 'moon.pkg'), `import {
  "bobaoxu2001/moon-settle" @settle, ${csv} ${json}
}
pkgtype(kind: "executable")
`);
    writeFileSync(join(dev, name, 'main.mbt'), source);
    try {
      tool(dev, 'moon', 'build', name, '--release', '--target', 'js', '--frozen');
      const result = JSON.parse(tool(dev, process.execPath, join(out, name, name + '.js')));
      evidence[kind] = result === true || result.reports?.some(r => r.plans?.length)
        ? '示例独立编译并运行成功' : '示例运行后未得到可用结果';
    } catch { evidence[kind] = '示例未能完成编译或运行'; }
  }
  return evidence;
}

function consumer(root, tmp) {
  const pack = join(tmp, 'archive'), pkg = join(tmp, 'pkg'), dev = join(tmp, 'dev');
  tool(root, 'moon', 'package', '--frozen', '--target-dir', pack);
  const zip = readdirSync(join(pack, 'publish')).find(name => name.endsWith('.zip'));
  tool(tmp, 'unzip', '-q', join(pack, 'publish', zip), '-d', pkg);
  const version = read(join(pkg, 'moon.mod')).match(/^version\s*=\s*"([^"]+)"/m)[1];
  mkdirSync(join(dev, 'api'), {recursive:true});
  writeFileSync(join(tmp, 'moon.work'), 'members = ["dev", "pkg"]\n');
  writeFileSync(join(dev, 'moon.mod'), `name = "trial/external"
import { "bobaoxu2001/moon-settle@${version}", }
`);
  writeFileSync(join(dev, 'api/moon.pkg'), `import {
  "bobaoxu2001/moon-settle" @settle, "bobaoxu2001/moon-settle/csv" @csv,
  "moonbitlang/core/json",
}
pkgtype(kind: "foreign_library")
options(link: {"js": {"format": "cjs"}})
`);
  writeFileSync(join(dev, 'api/consumer.mbt'), read(new URL('../consumer.template', import.meta.url)));
  tool(dev, 'moon', 'build', 'api', '--release', '--target', 'js', '--frozen', '--deny-warn');
  const out = join(tmp, '_build/js/release/build/trial/external');
  return {api:createRequire(import.meta.url)(join(out, 'api/api.js')), docs:examples(pkg, dev, out)};
}

const link = (batch, credit, required = true) => ({batch, credit, required});
const row = {account:'分店', currency:'CNY', day:1};
const batch = (id, v) => ({...row, id, gross:String(v), refund:'0', fee:'0'});
const credit = (id, v) => ({...row, id, amount:String(v)});
function ledger(a, b, extra = {}) {
  return {batches:a.map((v,i) => batch('B'+i,v)), credits:b.map((v,i) => credit('C'+i,v)),
    window:3, max_parts:3, budget:50000, ...extra};
}
const day = (q, dates) => {
  [...q.batches, ...q.credits].forEach((r,i) => { r.day = dates[i]; });
  return q;
};

// Domain, goal, fresh source factory, expected first observation, final status.
// Synthetic corrections below are test interventions, never automatic ledger edits.
const scenarios = [
  ['手续费核算','区分折扣退款与手续费', () => {
    const q = ledger([120],[100]); Object.assign(q.batches[0], {fee:'3', refund:'17'}); return q;
  }, 'unique'],
  ['分两笔到账','验证拆分上限过小的影响', () => ledger([10],[7,3],{max_parts:1}), 'amount'],
  ['跨日归集','让一笔银行入账覆盖不同日期的三批款', () => day(ledger([2,4,6],[12]),[1,2,3,4]), 'unique'],
  ['节假日延期','按建议的最小窗口重试晚到入账', () => day(ledger([9],[9]),[1,8]), 'late'],
  ['倒序日期','在信用记录早于结算时检查日期源', () => day(ledger([8],[8]),[2,1]), 'early'],
  ['大额汇总','捕捉安全整数范围外合计的一分差异', () => {
    const n = '4000000000000001'; return ledger([n,n,n],[n,n,'4000000000000000']);
  }, 'delta','ambiguous'],
  ['多笔等值款','区分三笔同额入账与一笔固定入账', () => ledger([5,5,5,8],[5,5,5,8]), 'ambiguous'],
  ['两组独立歧义','明确不同到账周期各自的变动范围', () => day(ledger([3,3,8,8],[3,3,8,8]),[1,1,9,9,1,1,9,9]), 'ambiguous'],
  ['混合拆合','排除同额优先匹配导致的错误归属', () => day(ledger([10,6,4],[10,6,4]),[1,2,2,3,1,1]), 'unique'],
  ['密集批处理','在搜索用尽步数后重新核对', () => ledger([3,1,2,3],[1,2,3,3],{budget:1}), 'limit','ambiguous'],
  ['按组复核','区分已有多解与尚未确认的组', () => ledger([3,1,2,3],[1,2,3,3],{budget:60}), 'unknown','ambiguous'],
  ['凭证冲突','找出数据合规但使完整匹配失效的约束', () => ledger([5,8],[5,8],{links:[link('B0','C1')]}), 'evidence'],
  ['回单去重','拦截同一对记录的重复确认', () => ledger([7],[7],{links:[link('B0','C0'),link('B0','C0')]}), 'duplicate batch-credit'],
  ['历史流水迁移','修正来源中重复使用的银行编号', () => {
    const q = ledger([9],[5,4]); q.credits[1].id = 'C0'; return q;
  }, 'duplicate id'],
  ['外币格式','检测错误的小写币种', () => {
    const q=ledger([80],[80]); q.credits[0].currency='cny'; return q;
  }, 'currency'],
  ['全额退款','识别扣减后非正净额并隔离错误记录', () => {
    const q=ledger([10,8],[8]); q.batches[0].refund='10'; return q;
  }, 'non-positive'],
  ['过期关联','剔除旧账本引用的失效银行编号', () => ledger([4],[4],{links:[link('B0','old')]}), 'unknown credit'],
  ['跨系统同号','允许结算端和银行端使用相同编号', () => {
    const q=ledger([8,8],[8,8]); q.credits[0].id='B0'; q.links=[link('B0','B0')]; return q;
  }, 'unique'],
  ['等额小票归集','验证六笔合并的最大合法组', () => ledger(Array(6).fill(1),[6],{max_parts:6}), 'unique'],
  ['局部凭证','检查只锁定一条边时整组仍可变化', () => ledger([10,6],[4,6,6],{links:[link('B0','C0')]}), 'ambiguous'],
  ['反向凭证','通过排除一条边解除等额歧义', () => ledger([6,6],[6,6],{links:[link('B0','C0',false)]}), 'unique'],
  ['收款分摊','验证多个等额拆分组的可替换性', () => ledger([2,2,2],Array(6).fill(1),{links:[link('B0','C0')]}), 'ambiguous'],
  ['同日到账','确认零天窗口仍允许当天到账', () => ledger([11,7],[7,11],{window:0}), 'unique'],
  ['跨年归集','测试最大天数和窗口的包含边界', () => day(ledger([9,5],[14],{window:365}),[999635,1000000,1000000]), 'unique'],
  ['缺失入账','核对只有表头的银行数据再补入记录', () => ledger([19],[]), 'delta'],
];

const roles = [
  ['csv','表格导入开发者','复制示例再导入两张表'],
  ['replay','档案服务维护者','从带旧结果的存档重新计算'],
  ['partitions','多租户平台工程师','拼接不同账户的方案并整体验算'],
  ['focus','复核工作台开发者','为指定批次调取另一份完整方案'],
  ['net','账务接口工程师','逐行计算净额并核对总额'],
  ['ordering','并行管道维护者','比较乱序重放的决策与步数'],
  ['tamper','风控校验开发者','拒绝被改写的方案金额'],
  ['budget','容量规划工程师','找出刚能完成分类的步数'],
  ['contract','跨语言网关工程师','比较 JSON 和类型化接口的输出'],
  ['errors','监控告警开发者','根据结构化错误区分输入异常与业务状态'],
];

function csvTable(rows, names) {
  const quote = value => '"' + String(value).replaceAll('"','""') + '"';
  return '\ufeff' + [names.join(','), ...rows.map(r => names.map(n => quote(r[n])).join(','))].join('\r\n');
}

function repair(q, report, observation) {
  switch (observation) {
    case 'limit': case 'unknown': q.budget=200000; return '扩大搜索与复核预算';
    case 'late': q.window=report.diagnosis.min_window; return '窗口调至实测下界 '+q.window;
    case 'early': q.credits[0].day=q.batches[0].day; return '按合成源更正提前入账日期';
    case 'amount': q.max_parts=q.credits.length; return '按拆分笔数放宽组上限';
    case 'delta': {
      const last=q.credits.findLast(c => c.account===report.account && c.currency===report.currency);
      if (!last) q.credits.push({...credit('C0',report.expected),account:report.account,currency:report.currency});
      else last.amount=String(BigInt(last.amount)-BigInt(report.delta));
      return '按合成差额 '+report.delta+' 补齐银行端';
    }
    case 'unknown credit': case 'duplicate batch-credit': case 'evidence':
      q.links.pop(); return '撤销最后一条模拟凭证';
    case 'duplicate id': q.credits[1].id='C1'; return '按合成源恢复第二个银行编号';
    case 'currency': q.credits[0].currency=q.credits[0].currency.toUpperCase(); return '标准化币种';
    case 'non-positive': q.batches.shift(); return '移出已全额退款的批次';
  }
}

function agent(env, id, role, scenario) {
  const [kind, job, method] = role;
  const [domain, task, create, expected, final = expected === 'ambiguous' ? 'ambiguous' : 'unique'] = scenario;
  const profile = job+'，关注'+domain;
  const goal = task+'，'+method;
  const steps = [], q = create();
  const {api, docs} = env;
  const result = (status,topic,advice) => ({id, profile, goal, steps, status, topic, advice});
  const typed = (query, op='solve', plan=[], focus='') =>
    JSON.parse(api.typed(JSON.stringify({links:[],...query,plan}),op,focus));
  const json = (query, focus='') => JSON.parse(api.solve(JSON.stringify(query),focus));
  const check = (plan, src=q) => typed(src,'verify',plan);
  const fromText = ['csv','contract','replay','errors'].includes(kind);
  const example = recipes[kind];
  let needsExample = !!example && kind !== 'focus';
  if (needsExample) steps.push('从项目首页查找'+example[0]+'用法，'+docs[kind]);
  if (kind === 'partitions') {
    q.batches.push({...batch('BX',21),account:'另店',currency:'EUR'});
    q.credits.push({...credit('CX',21),account:'另店',currency:'EUR'});
  }
  if (kind === 'csv') {
    for (const r of [...q.batches,...q.credits]) r.account='分店,"东区"';
  }
  function submit() {
    let src = q;
    if (kind === 'csv') {
      const a=csvTable(q.batches,['id','account','currency','day','gross','refund','fee']);
      const b=csvTable(q.credits,['id','account','currency','day','amount']);
      src=JSON.parse(api.csv(a,b,q.window,q.max_parts,q.budget));
      if (src.error) return src;
      assert.deepEqual(src.batches,q.batches);
      assert.deepEqual(src.credits,q.credits);
      if (q.links?.length) src.links=q.links;
      steps.push('导入带引号的双表，恢复 '+(src.batches.length+src.credits.length)+' 行');
    }
    if (kind === 'replay') {
      src=JSON.parse(api.restore(JSON.stringify({input:q, output:{reports:[{status:'stale'}]}})));
      if (src.error) return src;
      assert(!('output' in src));
      assert.deepEqual(src.links ?? [], q.links ?? []);
      steps.push('重读存档，丢弃旧输出并保留 '+(src.links?.length ?? 0)+' 条凭证');
    }
    return fromText ? json(src) : typed(src);
  }
  try {
    const key = r => r.account === q.batches[0].account;
    let answer = submit();
    let r = answer.reports?.find(key);
    const observation = answer.error
      ? ['unknown credit','duplicate batch-credit','duplicate id','currency','non-positive']
        .find(t => answer.error.includes(t)) || 'invalid'
      : r.status === 'limit' ? 'limit'
      : r.stability.includes('unknown') ? 'unknown'
      : r.diagnosis.code === 'window' ? (r.diagnosis.min_window === null ? 'early' : 'late')
      : r.diagnosis.code;
    const originalCode = answer.code;
    const inputError = typeof answer.error === 'string';
    steps.push((fromText?'提交文本输入':'提交类型化记录')+'，返回 '+(answer.error || observation)
      +(kind === 'errors' && inputError ? '，错误码 '+(originalCode ?? '缺失') : ''));
    if (kind === 'errors' && inputError && originalCode !== undefined) {
      const isLink = ['unknown credit','duplicate batch-credit'].includes(expected);
      assert.equal(originalCode, isLink ? 'invalid_links' : 'invalid_rows');
    }
    assert.equal(observation, expected, '首次返回与合成账本的预期不符');
    const action = repair(q, r, observation);
    if (action) {
      answer = submit();
      r=answer.reports?.find(key);
      steps.push(action+'，重试返回 '+(answer.error || r?.status));
    }
    assert.equal(r?.status, final, '未能恢复为预期的完整方案');
    const plan=r.plans[0];
    let keep;
    switch (kind) {
      case 'csv':
        assert.equal(check(plan),true);
        steps.push('用原始记录核验导入方案，整组验算通过');
        keep='保留双表转请求再核算的示例，带逗号和引号的账户能准确还原';
        break;
      case 'replay':
        assert.deepEqual(typed(q),answer);
        steps.push('原始类型化求解与存档重算结果一致');
        keep='保留存档重算示例，替换旧输出没有影响新结果';
        break;
      case 'partitions': {
        const partial=check(plan);
        assert.match(partial.error,/unassigned/);
        const all=answer.reports.flatMap(item=>item.plans[0]);
        assert.equal(check(all),true);
        steps.push('单分区方案被拒，拼接 '+answer.reports.length+' 个分区后整体验算通过');
        keep='保留多分区拼接示例，能复现部分覆盖和完整覆盖的区别';
        break;
      }
      case 'focus': {
        let i=r.stability.findIndex((s,j)=>s==='variable' &&
          !r.diagnosis.batches.includes(plan[j].batches[0]));
        if (i<0) i=r.stability.indexOf('variable');
        if (i<0) {
          const stale=json(q,'absent');
          assert.match(stale.error,/unknown batch/);
          steps.push('无可变组，尝试过期焦点，接口拒绝未知编号');
          assert.deepEqual(json(q,plan[0].batches[0]),answer);
          steps.push('改用固定组编号，唯一方案保持不变');
          keep='保留无效焦点检查，避免误以为旧编号仍有对应方案';
        } else {
          needsExample=true;
          steps.push('从首页检索'+example[0]+'代码，'+docs[kind]);
          const focus=plan[i].batches[0];
          const alt=json(q,focus).reports[0];
          assert.deepEqual(alt.plans[0],plan);
          assert(alt.diagnosis.batches.includes(focus));
          assert.equal(check(alt.plans[1]),true);
          steps.push('指定 '+focus+'，首方案未变，第二方案改变目标组且验算通过');
          keep='保留指定组的反例用法，能验证目标变化且不更改第一份方案';
        }
        break;
      }
      case 'net': {
        const total = q.batches.reduce((s,b) => s+BigInt(typed({...q,batches:[b]},'net')),0n);
        assert.equal(r.expected,String(total));
        steps.push('逐批计算净额，整数合计 '+total+' 与报告一致');
        keep='保留整数净额 API 和字符串总额，便于逐行复算';
        break;
      }
      case 'ordering': {
        const reversed={...q, batches:q.batches.toReversed(), credits:q.credits.toReversed(),
          links:q.links?.toReversed() ?? []};
        assert.deepEqual(typed(reversed),answer);
        steps.push('反转输入顺序后方案与 '+(r.steps+r.audit_steps)+' 步消耗一致');
        keep='保留稳定排序，重放时无需按输入顺序重排方案';
        break;
      }
      case 'tamper': {
        const fake=structuredClone(plan);
        fake[0].amount=String(BigInt(fake[0].amount)+1n);
        assert.match(check(fake).error,/claimed/);
        assert.equal(check(plan),true);
        steps.push('首组金额多填一个单位被拒，恢复原值后验算通过');
        keep='保留金额复核，能发现方案金额被改动一个最小单位';
        break;
      }
      case 'budget': {
        const exact=typed({...q,budget:r.steps}).reports[0];
        assert.equal(exact.status,final);
        assert.deepEqual(exact.plans,r.plans);
        steps.push('预算降至 '+r.steps+' 步，保留完整分类与方案');
        if (r.steps>1) {
          const cut=typed({...q,budget:r.steps-1}).reports[0];
          assert.equal(cut.status,'limit'); assert.equal(cut.plans.length,0);
          steps.push('预算再减一步，返回 limit 且没有半成品');
        }
        keep='保留独立搜索步数，便于测量分类所需预算';
        break;
      }
      case 'contract':
        assert.deepEqual(typed(q),answer);
        assert.equal(typeof r.expected,'string');
        steps.push('对照公开类型接口，状态、金额和分组完全一致');
        keep='保留两种接口的一致输出，便于跨语言回归核对';
        break;
      case 'errors':
        assert.equal(check(plan),true);
        steps.push('重新验算有效方案成功，业务分类为 '+r.diagnosis.code);
        if (inputError && originalCode === undefined) return result('friction','error-code',
          domain+'的输入错误仅有文本，建议增加稳定错误码，避免告警规则解析英文句子。');
        keep=inputError ? '保留输入错误码 '+originalCode+'，便于将告警路由到对应的处理流程'
          : '保留诊断码 '+r.diagnosis.code+'，便于把业务状态和校验问题分开处理';
        break;
    }
    if (needsExample && docs[kind] !== '示例独立编译并运行成功') {
      return result('friction','example-'+kind,domain+'已通过接口验证，建议在接入文档提供能运行的'+example[0]+'示例。');
    }
    return result('ok','api-'+kind,domain+'场景建议'+keep+'。');
  } catch (error) {
    steps.push('核验未通过，停止本条模拟');
    return result('blocked','api-'+kind,domain+'接入未完成，请复查'+method+'时的返回值。');
  }
}

export async function run(root) {
  const tmp=mkdtempSync(join(tmpdir(),'settle-external-'));
  try {
    const env=consumer(root,tmp);
    const results=[];
    for (const role of roles) for (const scenario of scenarios) {
      const id='D'+String(results.length+1).padStart(3,'0');
      results.push(agent(env,id,role,scenario));
    }
    return results;
  } finally {
    rmSync(tmp,{recursive:true,force:true});
  }
}
