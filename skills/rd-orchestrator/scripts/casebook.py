"""Business case design and per-candidate results for independent acceptance."""
from pathlib import Path
import html, os, re, tempfile
import delivery, projects, schedule
from projects import require
from routing_policy import safe

def required(t):
    return bool(t.get('build',{}).get('caseDesign') and not t.get('verification'))

def valid(t):
    plan=t.get('casePlan',{})
    return bool(plan and plan['version']==t['version'] and plan['candidate']==t['candidate']
                and set(plan['steps'])==set(t['cases']))

def cell(text):
    return html.escape(str(text),quote=False).replace('|','&#124;').replace('\r','').replace('\n','<br>')

def slug(value):
    import hashlib
    s=re.sub(r'[^\w-]+','-',str(value)).strip('-')[:42] or 'case'
    return s+'-'+hashlib.sha256(str(value).encode()).hexdigest()[:10]

def location(db,t,module,feature):
    for name in (module,feature):
        require(isinstance(name,str) and re.fullmatch(r'[\w-]{1,64}',name) and not Path(name).is_reserved(),
                'module 和 feature 用业务模块和功能名，如 catalog、filters')
    root=Path(projects.bound(db,t)['root']).resolve(strict=True)
    rel=Path('docs')/module/'testing'/feature
    folder=root/rel
    require(folder.resolve()==folder,'文档路径有重定向，核实项目')
    # Keep tracked worktrees clean. No project-wide staging or edits to ignore rules.
    if (delivery.git(root,'ls-files','--',rel.as_posix()) or
            not delivery.git(root,'check-ignore','--',(rel/'cases.md').as_posix(),ok=(0,1)) or
            not delivery.git(root,'check-ignore','--',(rel/'runs/example.md').as_posix(),ok=(0,1))):
        folder=projects.home(db).resolve()/'projects'/t['projectId']/rel
    require(folder.resolve()==folder,'用例路径有重定向')
    return folder

def save(path,old,data):
    require(path.resolve()==path and not path.is_symlink(),'不写入重定向文档')
    if data==old:return
    path.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as f:
        tmp=Path(f.name)
        f.write(data)
    try:
        if old is None:
            os.link(tmp,path)
        else:
            require(path.read_bytes()==old,'文档已被其他操作更新，重新核对')
            os.replace(tmp,path)
    finally:tmp.unlink(missing_ok=True)

def table(row):
    return '| '+' | '.join(map(cell,row))+' |'

def selected(db,t,request):
    """Read only the selected definitions from the requested project and prior candidate."""
    src=request.get('fromItem')
    mapping=request.get('select')
    require(type(src) is int and isinstance(mapping,dict) and mapping,
            '按 fromItem 和 select 指定用例编号到本次验收项的映射')
    row=db.execute("""SELECT data FROM tickets WHERE id=? AND
        json_extract(data,'$.projectId')=?""",(src,t['projectId'])).fetchone()
    require(row,'用例来源须为本项目已有事项')
    import json
    original=json.loads(row[0])
    require(valid(original),'原事项没有已登记的用例，请按功能目录核实')
    p=original['casePlan']
    path=location(db,t,p['module'],p['feature'])/'cases.md'
    require(path.resolve()==path and path.is_file(),'原功能用例文档不存在')
    text=path.read_text(encoding='utf8')
    cases={};steps={}
    for k,ac in mapping.items():
        require(k in p['steps'] and ac in t['criteria'],'核对用例编号及本次验收项 '+k)
        case=original['cases'][k]
        step=p['steps'][k]
        require(block(k,case,step) in text,'功能库中的 '+k+' 已变化，按新定义重新设计')
        cases[k]=dict(case,ac=ac)
        steps[k]=step
    return dict(cases=cases,source=dict(fromItem=src,module=p['module'],feature=p['feature'],steps=steps,
                                          **reuse_info(t,original,request)))

def reuse_info(t,original,request):
    """Hints are opt-in, scoped to the original project, feature and environment."""
    same_env=original.get('environment')==t.get('environment')
    info={}
    if same_env:
        info['usage']={role:row['text'] for role,row in original.get('usage',{}).items()
                       if set(row['ac']) & {original['cases'][k]['ac'] for k in request['select']}}
    if 'copyFrom' not in request:return info
    name=safe(request['copyFrom'],180)
    require(same_env and original.get('stage')=='done' and original.get('projectId')==t.get('projectId')
            and original['item']!=t['item'] and original.get('caseReport',{}).get('candidate')==original.get('candidate'),
            '仅允许同项目同环境已结单且有对应记录的独立测试对象')
    report=original['caseReport']
    saved=report.get('fixture',{})
    if not saved:
        # Earlier receipts described the unique generated name in actual observations.
        match=re.fullmatch(r'QA(\d+)-V(\d+)-[0-9a-f]{12}-[\w.-]+',name)
        require(match and int(match[1])==original['item'] and int(match[2])==original['version']
                and any(r['status']=='PASS' and re.search(r'(?<![\w.-])'+re.escape(name)+r'(?![\w.-])',r['actual']) for r in report['results'].values()),
                '原回执不能证明这是已创建的测试对象，请核对或选择新建')
    else:require(saved.get('name')==name and saved.get('retained') is True,'该对象不在已确认保留清单中')
    info['copyFrom']=name
    return info

def submit_results(t,x,actor):
    """Stage a structured receipt. The lead still verifies it and owns the verdict."""
    import rd, handoff
    j=t['jobs'].get(x['job'],{})
    require(required(t) and valid(t) and t['stage']=='test' and j.get('role')==rd.QA
            and actor and j.get('chat')==actor and j.get('ref')==x['ref']
            and j.get('after') and j['after']==j.get('before'),'需原测试岗完成同版本前后观测')
    data=x['receipt']
    require(isinstance(data,dict) and set(data)<={'results','accountStatus','fixture'} and
            isinstance(data.get('results'),dict),'只传 results、账号退出状态和可选 fixture')
    if j.get('account'):require(data.get('accountStatus') in ('logged-out','unused','unknown'),'请按实际状态填 accountStatus')
    else:require('accountStatus' not in data,'未分配账号，无须传退出状态')
    require(set(data['results'])==set(t['cases']),'本次报告需逐项状态，未执行写 UNTESTED。部分补验沿用 review')
    import copy
    probe=copy.deepcopy(t)
    handoff.record(probe,j,dict(data,completed=True))
    require(not j.get('receipt') or j['receipt']==data,'已提交，不能覆盖原回执')
    j['receipt']=data
    j['progressAt']=rd.now()
    j['checkpoint']=dict(at=j['progressAt'],done='逐项实测回执已登记',next='负责人核实结论',sideEffects='核对本次测试对象与退出状态')

def disposition(t,rows):
    from collections import Counter
    require(set(rows)==set(t['cases']),'结果缺项，请核对本次范围')
    counts=Counter(r['status'] for r in rows.values())
    require(not any(r['status']=='PASS' and r['via']!=t['cases'][k]['via'] for k,r in rows.items()),
            '证据渠道不符，核实原回执后用 review，不自动结单')
    state='FAIL' if counts['FAIL'] else 'BLOCKED' if counts['BLOCKED'] else 'UNTESTED' if counts['UNTESTED'] else 'PASS'
    return dict(result=state,counts=dict(counts),issues={k:r['status'] for k,r in rows.items() if r['status']!='PASS'})

def block(k,c,row):
    identity=slug(k)
    return '\n'.join([f'<!-- case {identity} -->',f"### {cell(k)} · {cell(c['action'])}",'',
            table(['优先级','类型','渠道','操作与输入','预期结果']),'|---|---|---|---|---|',
            table([row['priority'],row['kind'],c['via'],row['input'],c['expect']]),f'<!-- /case {identity} -->'])

def timings(db,t):
    import datetime as dt
    ref=t['caseReport']['ref']
    times={}
    for ts,op,point in db.execute("""SELECT ts,json_extract(data,'$.op'),json_extract(data,'$.point')
         FROM events WHERE item=? AND json_extract(data,'$.ref')=? ORDER BY rowid""",(t['item'],ref)):
        times[point if op=='observe' else op]=dt.datetime.fromisoformat(ts)
    times['report']=dt.datetime.now(dt.timezone.utc)
    parts=[]
    for a,b,name in [('attach','test-plan','接单至用例登记'),('test-plan','before','运行准备'),
                     ('before','after','实测窗口'),('after','report','整理回执至出报告')]:
        if a in times and b in times:parts.append(name+' '+str(round((times[b]-times[a]).total_seconds()))+' 秒')
    return ' · '.join(parts)

def catalog(path,t,p):
    require(path.resolve()==path,'用例文件路径异常')
    old=path.read_bytes() if path.exists() else None
    title=f"# {p['feature']} · 可复用测试用例"
    text=old.decode('utf8') if old is not None else title+'\n\n按功能维护。执行结果按事项和候选版本保存在 runs。\n'
    for k,c in t['cases'].items():
        row=p['steps'][k]
        identity=slug(k)
        a,b=f'<!-- case {identity} -->',f'<!-- /case {identity} -->'
        section=block(k,c,row)
        require(text.count(a)==text.count(b)<=1 and text.find(a)<=text.find(b),'保留已有内容，核实用例标记')
        if a in text:
            i,j=text.index(a),text.index(b)+len(b)
            existing=text[i:j].replace('\r\n','\n')
            if existing==section:continue
            require(k in p['changed'],'已有同号用例内容不同，复用原定义、换稳定编号或在 changed 明确列出需更新编号：'+k)
            text=text[:i]+section+text[j:]
        else:text+='\n'+section+'\n'
    save(path,old,text.encode('utf8'))

def publish(db,t,results=False):
    import rd, handoff
    p=t['casePlan']
    folder=location(db,t,p['module'],p['feature'])
    path=folder/'cases.md'
    if not results:
        catalog(path,t,p)
        return str(path)
    require(path==Path(p['file']),'用例目录变化，核实原计划')
    report=t['caseReport']
    gaps=handoff.gaps(t)
    counts={s:sum(gaps.get(k,'PASS')==s for k in t['cases']) for s in ('PASS','FAIL','BLOCKED')}
    untested=sum(gaps.get(k) in ('UNTESTED','缺结果') for k in t['cases'])
    incomplete=len(t['cases'])-sum(counts.values())-untested
    tested=counts['PASS']+counts['FAIL']+incomplete
    run=folder/'runs'/str(t['item'])/('v'+str(t['version'])+'-'+slug(t['candidate']))
    # One immutable record per actual test assignment. Only the affected cases are selected.
    import hashlib
    file=run/('验收-'+hashlib.sha256(report['ref'].encode()).hexdigest()[:12]+'.md')
    fixture=report.get('fixture',{})
    reused=sum(1 for ref in report['refs'].values() if ref!=report['ref'])
    source=t.get('caseSource',{})
    lines=[f"# {cell(t['title'])} · 独立验收",'',
        ('用例来源 · #'+str(source['fromItem'])+'，仅复用步骤，结果按本轮证据判定。' if source else ''),'',
        ('**本轮仍有未通过项**' if gaps else '**所选范围全部通过**')+f" · 本轮实测 {tested-reused} · 同版沿用 {reused}",'',
        f"测试对象 · {cell(fixture['name'])} · {cell(fixture['method'])} · {cell(fixture['note'])}" if fixture else '','',
        f"事项 #{t['item']} · 需求 v{t['version']} · {cell(t['candidate'])} · {cell(t['environment'])} · {cell(t['build']['head'][:12])}",
        '',f"登记时间 {rd.now()} · [功能用例](../../../cases.md)",'',
        f"执行范围 · {p['scope']} · {cell(p['limits'])}",'',f"前置与数据 · {cell(p['preconditions'])}",'',
        timings(db,t),'','耗时按调度事件统计，包含操作和等待，不等于产品接口响应时间。','',
        f"通过 {counts['PASS']} · 失败 {counts['FAIL']} · 阻塞 {counts['BLOCKED']} · 未测 {untested} · 渠道不符 {incomplete}",'',
        f"已执行 {tested}/{len(t['cases'])} 项。"+('存在未通过项，不能判定整体通过。' if gaps else '本次选中范围逐项通过。'),
        '## 逐项结果','','| 编号 | 优先级 | 渠道 | 结果 | 实际表现 | 证据 |','|---|---|---|---|---|---|']
    detail=[]
    for k,c in t['cases'].items():
        row=report['results'].get(k,{})
        state=gaps.get(k,'PASS') if row else 'UNTESTED'
        if k in report.get('retested',{}):state+='（前次 '+report['retested'][k]+'）'
        if row and report['refs'][k]!=report['ref']:state+='（同版沿用）'
        step=p['steps'][k]
        lines.append(table([k,step['priority'],row.get('via','—'),state,row.get('actual','未回传'),row.get('evidence','—')]))
        detail.append(table([k,c['ac'],c['action'],step['input'],c['expect']]))
    if gaps:
        lines.extend(['','## 未完成项与复验范围',''])
        for k,v in gaps.items():
            lines.append(f"- {cell(k)} · {cell(v)} · {cell(t['cases'][k]['expect'])}")
    lines.extend(['','## 本轮判定依据','','| 编号 | 验收项 | 操作 | 输入与条件 | 预期 |','|---|---|---|---|---|',*detail])
    save(file,None,('\n'.join(lines)+'\n').encode('utf8'))
    return str(file)

def submit(db,t,x,actor):
    import rd, handoff
    j=t['jobs'].get(x['job'],{})
    require(required(t) and t['stage']=='test' and schedule.allowed(db,t) and j.get('role')==rd.QA
            and actor and j.get('chat')==actor and j.get('ref')==x['ref'] and not j.get('before'),
            '仅已绑定的测试工程师在实测前登记用例')
    require(not t.get('casePlan'),'本候选已有用例，请读 context.casePlan，不重复写入')
    delivery.verify(db,t,True)
    spec=x['plan']
    source=t.get('caseSource')
    if source and isinstance(spec,dict):
        require(spec.get('module',source['module'])==source['module'] and spec.get('feature',source['feature'])==source['feature'],
                '沿用原功能目录，不能把其他功能材料混入')
        spec=dict(spec,module=source['module'],feature=source['feature'],
                  steps={**source['steps'],**spec.get('steps',{})})
    require(isinstance(spec,dict) and set(spec)<={'module','feature','scope','changed','preconditions','steps','limits','extra'},
            '请传 module、feature、scope、preconditions、steps、limits，可附 extra 和 changed')
    if 'extra' in spec:
        require(isinstance(spec['extra'],dict) and all(isinstance(c,dict) and c.get('via') not in ('mock','source') for c in spec['extra'].values()),
                '独立黑盒新增用例须按实际渠道验证')
        handoff.define(t,dict(cases=spec['extra']))
    cases=t['cases']
    require(all(c['via'] not in ('source','mock') for c in cases.values()),'黑盒验收不接受源码或模拟结果作为实测')
    require({c['ac'] for c in cases.values()}==set(t['criteria']),'用例未覆盖全部验收项')
    steps=spec.get('steps')
    require(isinstance(steps,dict) and set(steps)==set(cases),'steps 须逐项覆盖原编号和新增用例 '+', '.join(cases))
    seen=set()
    for key,row in steps.items():
        require(isinstance(row,dict) and set(row)=={'priority','kind','input'} and row['priority'] in ('P0','P1','P2','P3')
                and row['kind'] in ('主路径','分支','边界','异常','回归','状态转换','交接'),key+' 需 priority、kind 和 input')
        safe(row['input'],2000)
        c=cases[key]
        signature=(c['action'],c['expect'],row['input'].strip())
        require(signature not in seen,'重复用例，请区分输入与预期')
        seen.add(signature)
    kinds={r['kind'] for r in steps.values()}
    scope=spec.get('scope','impact')
    require(scope in ('full','impact','retest'),'scope 用 full、impact 或 retest')
    if scope=='full':
        require('主路径' in kinds and kinds-{'主路径','交接'},'全量验收须有主路径及分支、边界或回归')
    else:require(kinds-{'交接'},'至少需要一项真实业务操作')
    changed=spec.get('changed',[])
    require(isinstance(changed,list) and set(changed)<=set(cases),'changed 只能填写本次确认变更的用例编号')
    p=dict(module=spec.get('module'),feature=spec.get('feature'),scope=scope,changed=changed,preconditions=safe(spec.get('preconditions'),2000),
           limits=safe(spec.get('limits'),2000),steps=steps,
           candidate=t['candidate'],version=t['version'],ref=j['ref'])
    t['casePlan']=p
    p['file']=publish(db,t)
    j['progressAt']=rd.now()
    j['checkpoint']=dict(at=j['progressAt'],done=f"已登记 {len(cases)} 项用例",next='按用例实测',sideEffects='仅更新测试用例文档')

def blocked_report(t):
    """Check a delivered report independently of the product verdict."""
    import handoff
    assessment=t.get('assessment',{})
    report=t.get('caseReport',{})
    ref=report.get('ref')
    require(t.get('strategy',{}).get('workType')=='verify' or t.get('mode')=='report',
            '研发交付的阻塞仍需复验，不能仅凭报告关闭')
    require(required(t) and valid(t) and assessment.get('result')=='BLOCKED'
            and assessment.get('candidate')==t['candidate']==report.get('candidate')
            and assessment.get('version')==report.get('version')==t['version']
            and ref and ref==assessment.get('testRef')==t.get('runtimeProof',{}).get('ref')
            and t.get('runtimeProof',{}).get('candidate')==t['candidate']
            and set(report.get('results',{}))==set(t['cases']) and Path(report.get('file','')).is_file(),
            '仅核对有完整逐项结果、实测版本和报告的阻塞交付')
    issues=handoff.gaps(dict(t,stage='test',testRef=ref))
    require(issues and 'BLOCKED' in issues.values(),'缺少与裁决一致的阻塞项')
    t.update(stage='done',owner='研发总负责人',reportedFailures=sorted({t['cases'][k]['ac'] for k in issues}),
             next='报告已交付，产品未全通过',testRef=ref,reportGaps=issues)
    t.pop('previous',None)

def reconcile(db,t,x,ts):
    import rd
    rec=schedule.native(db,t['item'])
    require(t['stage']=='blocked' and t.get('previous')=='test' and t.get('coordinatorChat')
            and not t['jobs'] and not rd.waits(t) and not any(t.get(k) for k in
            ('approval','handoffs','checkStop','repair','nextBatch','changeDraft','workspaceWait','verification'))
            and rec.get('status')=='done' and rec.get('chat')==t['coordinatorChat'] and rec.get('title')==t['title']
            and x.get('reviewed') is True and x.get('candidate')==t['candidate'] and x.get('reportOnly') is True,
            '仅同步已确认报告交付且原生卡已经关闭的独立核查，不改产品裁决')
    blocked_report(t)
    t.update(mode='report',scopeReason=rd.val(x,'note'),synced=t['rev']+1,nativeVersion=rec['nativeVersion'])
    import evolution
    evolution.record(db,t,dict(version=t['version'],result='BLOCKED',candidate=t['candidate'],evidence=t['evidence']),ts)
