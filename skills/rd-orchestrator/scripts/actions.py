"""Compact coordinator actions. Use the same verified transitions as rd.py apply."""
import json, sqlite3, contextlib, tempfile, re, uuid
from pathlib import Path
import coord, rd, handoff, routing_policy as policy, schedule, projects, task_graph
from projects import require

ACTIONS={'reconcile-report':'reconcile-report','reconcile-history':'reconcile-history','guides':'guides','checked':'checked','plan':'plan','workspace':'workspace','build':'build','dispatch':'reserve','review':'release',
         'verify':'candidate','decide':'verdict','approve':'review','change':'change','attach':'attach','finish':'sync'}

def load(home,item):
    with contextlib.closing(sqlite3.connect((home/'state.sqlite').as_uri()+'?mode=ro',uri=True)) as db:
        row=db.execute('SELECT data FROM tickets WHERE id=?',(item,)).fetchone()
        require(row,'未登记事项，请先核对本单卡号')
        return json.loads(row[0])

def service_notice(records):
    bad=[k+'='+r['state'] for k,r in records.items() if r['state'] in ('down','degraded')]
    if bad:return '交接时健康异常（'+', '.join(bad)+'），不可据此认定可用。单列实际影响，不推断需重启。'
    return ''

def summary(t,value):
    notice=service_notice(handoff.services(t))
    if not notice or not isinstance(value,str) or value.startswith(notice):return value
    require(len(value)+len(notice)<=500,'有异常组件，请单列事实并精简摘要至 '+str(500-len(notice))+' 字')
    return notice+value

def status(t):
    n=rd.next_step(t)
    step=t['stage']
    records=handoff.services(t)
    if service_notice(records):n['healthNotice']=service_notice(records)
    jobs={k:{f:j[f] for f in ('role','ref','checkpoint','commits','attention','testData') if f in j} for k,j in t['jobs'].items()}
    for key,job in t['jobs'].items():
        if job.get('receipt'):
            jobs[key]['receipt']=job['receipt']
        hint_progress=rd.efficiency.progress_hint(job)
        if hint_progress:jobs[key]['progressHint']=hint_progress
    current=bool(step in ('build','fix') and t.get('smoke') and not jobs and not n.get('devCheck') and rd.devcheck.fresh(t,check_artifacts=False))
    if step in ('build','fix'):
        if t.get('lastSmoke'):
            n['lastSmoke']=dict(t['lastSmoke'],current=current)
        if t.get('developers'):n['delivered']=list(t['developers'])
        if rd.devcheck.unfinished(t):n['regressionGaps']=rd.devcheck.unfinished(t)
    if t.get('usage'):n['usageRoles']=list(t['usage'])
    gaps=handoff.gaps(t) if step=='test' and t.get('testRef') else {}
    if step=='done' and t.get('synced')!=t['rev']:hint='finish'
    elif n.get('awaiting') or n.get('nextAction'):hint=n.get('awaiting') or n['nextAction']
    elif jobs:hint='核实未绑定消息，勿重发' if any(not j.get('ref') for j in jobs.values()) else '收到终态回执后 review'
    elif rd.waits(t):hint='已有排队，待资源通知'
    elif step=='done':hint='finish' if t.get('synced')!=t['rev'] else '已结单'
    elif step in rd.HOLD|rd.CLOSED:hint=t.get('next')
    elif step=='build' and t.get('strategy',{}).get('workType')=='verify' and not t.get('verification'):hint='核实运行对象后 verify，再 dispatch 验收'
    elif n.get('devCheck'):hint=n['devCheck']['action']
    elif n.get('dispatch'):hint='dispatch'
    elif rd.devcheck.eligible(t) and current:hint='verify'
    elif step=='queued':hint='plan'
    elif step=='plan' and rd.maintenance.active(t):hint='dispatch' if t.get('workspace') else 'workspace'
    elif step=='plan':hint='workspace' if t.get('projectId') and not t.get('workspace') else 'build 或准备审批'
    else:hint='dispatch 或核实交付后 verify'
    if len(jobs)==1 and next(iter(jobs.values())).get('receipt') and t.get('mode')=='report':
        hint='核对证据后 act report，传 ref、candidate、result、confirmed=true、reviewed=true、note'
    if gaps:hint='补齐缺项或 decide FAIL/BLOCKED，当前不能判通过'
    if t.get('caseReport',{}).get('ref') and t['caseReport']['ref']==t.get('testRef'):
        n['results']=t['caseReport']['results']
    if rd.maintenance.active(t) or t.get('maintenance'):
        n['maintenance']={k:v for k,v in t.get('maintenance',t.get('strategy',{})).items() if k!='index'}
    if t.get('reportGaps'):n['reportGaps']=t['reportGaps']
    if t['stage']=='test' and t.get('mode')=='report':n['reportMode']=True
    if t.get('caseSource'):n['selection']=dict(fromItem=t['caseSource']['fromItem'],cases=list(t['caseSource']['steps']),copyFrom=t['caseSource'].get('copyFrom'))
    if t.get('casePlan'):n['caseFile']=t['casePlan']['file']
    if t.get('caseReport',{}).get('file'):n['reportFile']=t['caseReport']['file']
    if t.get('checks'):n['checks']=t['checks']
    if t.get('workspace'):n['workspace']={k:t['workspace'].get(k) for k in ('mode','path','branch')}
    if t.get('requestRef'):n['replyTo']=t['requestRef']
    if t.get('repair'):n['repair']={k:t['repair'].get(k) for k in ('failed','owner','cause')}
    if t.get('approval'):n['approval']=t['approval'].get('step')
    if policy.joint(t):n['joint']=policy.joint(t)
    if rd.waits(t):n['queuedJobs']=list(rd.waits(t))
    if t.get('verification'):n['verification']=t['verification']['kind']
    if step=='test' and t.get('testRef') and not gaps:hint='decide'
    if step=='test' and not jobs and t.get('tester')==rd.QA and t.get('build',{}).get('validation')=='runtime':
        n['dataHint']='只读不传 dataMode。独立新建传 dataMode=create，自动分配前缀。改已有对象用 write 和真实 data:服务/对象ID。登录另传 accountPool。'
    return dict(item=t['item'],version=t['version'],rev=t['rev'],stage=step,criteria=t['criteria'],jobs=jobs,
                candidate=t.get('candidate'),head=t.get('workspace',{}).get('head'),services=records,
                cases=t.get('cases',{}),missing=gaps,next=hint,**n,**task_graph.preview(t))

def qa_note(t):
    if t['stage']!='test':return ''
    msg='无需查调度脚本、数据库或全量历史。先验业务主路径，工具报错按提示修正一次仍阻塞就反馈。'
    if rd.casebook.required(t):
        if t.get('mode')=='report' and t.get('strategy',{}).get('workType')=='verify':
            msg+='实测后先 observe after，注销并回收浏览器，再用 $receipt | ConvertTo-Json -Depth 10 -Compress | python3.11 -X utf8 $rd test-results $ref 登记一次。receipt 传 results、登录过则附 accountStatus、保留测试对象时附 fixture={name,method:copy或new,retained:布尔,note}。回复原负责人只需结论、缺口和证据摘要。'
        msg+=('同一候选补验复用 context.casePlan。' if rd.casebook.valid(t) else
              '仅按本轮目标和 usage 设计用例。若有 context.caseSource，已选步骤可直接沿用，只补新增编号，见 quality-gate 的用例登记示例。传 module、feature、scope（默认 impact，明确全验 full，补验 retest）、preconditions、limits、steps 后执行 rd.py test-plan <原消息ID>，成功再 observe before。原用例不可删减，独立分支使用 extra 分编号，逐项回传。')
    if t.get('build',{}).get('validation')=='runtime':
        digest=';runtimeDigest=$actualDigest' if t.get('build',{}).get('runtimeDigest') else ''
        msg+=("运行前后各登记一次，$ref 为本次原消息 ID，$rd 为上面的 rd.py 路径。"
              "实测服务 PID 与版本依据，前后保持同一描述。"+("每次独立取实际被测内容 SHA256 小写，和 context.runtimeDigest 比对。" if digest else "")+
              "PowerShell 示例，后测改为 after。\n"
              "@{point='before';runtime=@{pid=$servicePid;deployment=$checkedBuild"+digest+
              "}} | ConvertTo-Json -Depth 6 -Compress | python3.11 -X utf8 $rd observe $ref\n")
    return msg+'仅按本次原消息关联回复，无需读脚本或登记裁决。按 cases 编号和实际渠道逐项回传 results，status 取 PASS、FAIL、BLOCKED 或 UNTESTED，actual 和 evidence 各限500字，脱敏且不带查询串。如 {"C1":{"via":"ui","status":"PASS","actual":"实际结果","evidence":"可复核证据"}}，按实测填写。'

def dispatch(exe,t,x,out,apply):
    route=out['route']
    require(route['kind']=='bot' and route['type']=='question','只处理在用岗位 Bot')
    role=x['role']
    tag=x['event'][-10:]
    subject=f"#{t['item']} · {role} · {tag} · {t['title'][:22]}"
    body=(f"{subject}\n{x['note']}\n只执行本次范围。先用本条原消息 ID 读取 python3.11 -X utf8 "
          '"$HOME/.agents/skills/rd-orchestrator/scripts/rd.py" context <原消息ID>，核对版本及资源。'
          '终态按 context-manager 关联回复并在岗位聊天写结果。服务有变更或复用时附 services，验收按 cases 回传 results。')
    if rd.maintenance.active(t):
        body+='\n仅限本次授权的本地 Git 维护，按 context.maintenance 使用原生 Git。禁止改代码、推送和重启。保留本地修改，原回执列出新 HEAD、变更和核对结果。'
    if out.get('testData'):
        data=out['testData']
        body+='\n本轮测试数据前缀 '+data['prefix']+'。'+data['scope']+' 回执列出实际创建的测试对象和保留状态。'
    if out.get('testData',{}).get('copyFrom'):
        body+='\n优先通过正常页面复制 '+out['testData']['copyFrom']+'。确认本轮副本 ID 和源不同。旧对象不可见或不适用才新建，禁止越权。'
    if out.get('brief',{}).get('jointCheck'):
        body+='\n本轮仅联调，复用服务，按 context.jointCheck 实测。登记 observe 前后观测，回传 smokeStatus、evidence，不交 results、不改代码或服务。'
    elif role in rd.ENGINEERS and t['stage'] in ('build','fix') and not rd.maintenance.active(t):
        if out.get('brief',{}).get('regressionRequired'):body+='\n公共逻辑变更，回传 regression，覆盖新行为和既有调用。'
        body+='\n若有项目特有操作，终态附 usage 操作说明（按业务需要展开，长内容按场景分段）：入口、前置条件、最小配置、节点出口或交互要点。省略常规控件，不给测试结论。'
    if x.get('accountPool') or out.get('account'):
        body+='\n账号仅用当前派工已分配的身份。遵循 resource-manager 登录规范，禁止打印账号池、原始填充返回值或凭据。终态附 accountStatus，确认注销 logged-out、未登录 unused、未知 unknown、在线未执行 online。'
    if role==rd.QA:
        body+='\n'+qa_note(t)
        if t['stage']=='test':
            body+='\n先看 context.usage 和 caseSource。先跑最短可观察路径；副本就绪、首条结果、卡住时用原 ref 记 checkpoint。两次失败换方式仍受阻或五分钟无进展时报告具体障碍，保留现场，继续其他可验项。'
    if role==handoff.OPS:
        body+='\n按组件回传 services，如 {"frontend":{"action":"observed","version":"实测版本","pid":1234,"state":"ready","health":"实际就绪依据"}}。只读不更新。健康异常写 degraded/down，未知写 unknown，不凭存活结论建议复用。'
    with tempfile.TemporaryDirectory(prefix='rd-question-') as tmp:
        f=Path(tmp)/'body.txt'
        f.write_text(body,encoding='utf8')
        result=coord.cli(exe,'orchestration','send','--run',t['run'],'--type','question',
                         '--to',route['to'],'--chat',route['chat'],'--subject',subject,'--body-file',f)
    ref=result.get('messageId')
    if not ref:return dict(pending='核实原消息后 attach，勿重发',subject=subject)
    chat=route['chat']
    try:
        if chat=='new':
            listing=coord.cli(exe,'bot','chats','--bot',role)
            found=[r for r in listing['chats'] if not r.get('closed') and not r.get('home') and
                   re.sub(r'^'+re.escape(coord.MANAGER)+r'\s*[:：]\s*','',r.get('title') or '')==subject]
            require(listing['bot']==role and len(found)==1,'核对新会话标题')
            chat=found[0]['id']
        latest=apply('attach',dict(job=x['job'],ref=ref,chat=chat),out['rev'])
        return dict(ref=ref,chat=chat,tab=latest.get('tab'),attached=True)
    except (ValueError,KeyError,OSError,TypeError,coord.subprocess.SubprocessError):
        return dict(ref=ref,subject=subject,pending='已送达，核对本单绑定。未绑定只补 attach，勿重发')

def retest(opt,t,x,execute):
    """Compose existing transitions once, only for a new, linked, runtime-only report."""
    require(t['stage']=='queued' and t['mode']=='report' and t.get('strategy',{}).get('workType')=='verify'
            and not t.get('jobs') and not t.get('smallBatch') and not t.get('review',{}).get('steps')
            and t.get('relatedItem') and t['relatedItem']==x.get('fromItem') and x.get('reviewed') is True,
            '仅新受理的关联专项报告适用，请核实授权和版本。中途恢复用 next 补缺失动作')
    allowed={'fromItem','copyFrom','candidate','runtimeDigest','reviewed','accountPool','note','dataMode','job'}
    require(set(x)<=allowed and x.get('dataMode') in ('create','read') and
            (not x.get('copyFrom') or x['dataMode']=='create'),'只读选 read，获准新建或复制时选 create，其他范围走常规派工')
    require(re.fullmatch('[a-f0-9]{64}',str(x.get('runtimeDigest',''))),'先核实实际运行摘要')
    require(x.get('candidate') and x.get('job'),'填本轮唯一候选及 job')
    note=policy.safe(x.get('note'),1000)
    home=Path.home()/'.orca-rd'
    prior=load(home,x['fromItem'])
    require(prior.get('stage')=='done' and prior.get('environment')==t['environment'] and
            prior.get('projectId')==t['projectId'],'请使用同项目同环境的已结单测试来源')
    select={k:k for k in t['criteria']}
    with contextlib.closing(sqlite3.connect((home/'state.sqlite').as_uri()+'?mode=ro',uri=True)) as db:
        rd.casebook.selected(db,t,dict(x,select=select))
    def step(action,**payload):
        nonlocal t
        result=run(opt,dict(action=action,rev=t['rev'],**payload),execute)
        t=load(home,t['item'])
        require(t['rev']==result['rev'],'状态有变，请核对 next')
        return result
    step('plan',note=note)
    step('workspace',mode='runtime')
    step('build',fromItem=x['fromItem'],select=select,note=note,**({'copyFrom':x['copyFrom']} if x.get('copyFrom') else {}))
    step('verify',candidate=x['candidate'],validation='runtime',runtimeDigest=x['runtimeDigest'],note=note)
    return step('dispatch',role=rd.QA,job=x['job'],note=note,dataMode=x['dataMode'],environmentMode='exclusive',
                **({'accountPool':x['accountPool']} if x.get('accountPool') else {}))

def close_report(opt,t,x,execute):
    """Continue from the last durably recorded step. Never retry a native send."""
    require(t['mode']=='report' and rd.casebook.valid(t) and t.get('strategy',{}).get('workType')=='verify'
            and not t.get('verification') and not t.get('smallBatch') and not policy.joint(t)
            and t['stage'] in ('test','done') and not t.get('checkStop') and not t.get('approval')
            and not t.get('handoffs') and not rd.waits(t),'仅独立专项报告使用 report，研发任务按原流程核验')
    require(x.get('reviewed') is True and x.get('candidate')==t.get('candidate')
            and x.get('confirmed') is True and x.get('ref'),'请核实原测评人已结束、原消息、候选和证据')
    ref=x['ref']
    note=policy.safe(x.get('note'),320)
    if t['jobs']:
        require(len(t['jobs'])==1,'其他任务尚未结束')
        job,j=next(iter(t['jobs'].items()))
        require(j.get('ref')==ref and j['role']==rd.QA and j.get('receipt'),'等原测试岗用 test-results 登记完整实测回执')
        rows=j['receipt']['results']
    else:
        require(t.get('caseReport',{}).get('ref')==ref and t.get('testRef')==ref,'回执与交付版本不一致')
        rows=t['caseReport']['results']
    d=rd.casebook.disposition(t,rows)
    require(x.get('result')==d['result'] and d['result']!='UNTESTED','核验本次真实结果，存在未测项时改走 review 并补验。'+rd.dump(d))
    require('UNTESTED' not in d['counts'],'存在未测项，请 review 后补验')
    require(not t.get('assessment') or t['assessment']['result']==d['result'],'上轮裁决不一致')
    verdict=d['result']
    summaryText=verdict+' · '+', '.join(str(k)+' '+str(v) for k,v in d['counts'].items())+' · '+note
    def step(**payload):
        nonlocal t
        out=run(opt,dict(payload,rev=t['rev']),execute)
        t=load(Path.home()/'.orca-rd',t['item'])
        require(out['rev']==t['rev'],'进度变化，先核对 next')
        return out
    if t['jobs']:
        step(action='review',job=job,ref=ref,confirmed=True,completed=True,note=note)
    if t['stage']=='test':
        extra={}
        if verdict=='FAIL':extra['failed']=sorted({t['cases'][k]['ac'] for k,status in d['issues'].items() if status=='FAIL'})
        step(action='decide',candidate=t['candidate'],result=verdict,reviewed=True,note=note,evidence=summaryText,**extra)
    if t['stage']=='done' and t.get('synced')!=t['rev']:
        step(action='finish',note=summaryText)
    return dict(item=t['item'],stage=t['stage'],rev=t['rev'],reportFile=t['caseReport']['file'],
                next='已结单，按原消息回复入口一次' if t.get('synced')==t['rev'] else '核实 next',**d)

def run(opt,request,execute):
    home=Path.home()/'.orca-rd'
    require(not opt.sandbox,'现场操作由真实协调聊天执行，沙盒用离线模拟')
    t=load(home,int(opt.arg))
    if opt.action=='next':
        result=status(t)
        if t.get('projectId') and t['stage'] not in rd.CLOSED:
            with contextlib.closing(sqlite3.connect((home/'state.sqlite').as_uri()+'?mode=ro',uri=True)) as db:
                stopped=rd.action_errors.stopped(db,t)
                if stopped:result['stopNotice']=dict(operations=stopped,next='先反馈，条件改变后传 correction 简述变化')
                if not schedule.allowed(db,t):result['cardNotice']='核实原卡状态与归属。已获恢复指令时先更新原卡进度，勿新开单。'
                if projects.guides(projects.registry(db,t['projectId'])['root'])!=t.get('skillVersion'):
                    result['guideNotice']='无在途且核实变化后 act guides，传 reviewed=true 与 note'
        return result
    require(isinstance(request,dict),'传一个 JSON 对象')
    x=dict(request)
    action=x.pop('action',None)
    if action=='joint':
        require(x.setdefault('role',rd.devcheck.owner(t))==rd.devcheck.owner(t),'按页面或接口自动选择联调负责人')
        x.update(jointCheck=True,environmentMode='exclusive')
        x.setdefault('note','原岗复用本机服务验证主路径，回传联调证据')
        action='dispatch'
    require(action in ACTIONS or action in ('report','retest'),'可用 joint, retest, report, '+', '.join(ACTIONS))
    require(not set(x)&{'op','item','event','version','coordinatorChat','run','source','target','parentRef'},'勿传底层事件字段')
    rev=x.pop('rev',t['rev'])
    require(rev==t['rev'],'事项已变化，读 next 核对当前进度')
    require(t.get('coordinatorChat') and t.get('run'),'先用 coord.py init 绑定原卡及 Run')
    if action=='retest':return retest(opt,t,x,execute)
    if action=='report':return close_report(opt,t,x,execute)
    def apply(op,fields,revision):
        payload=dict(fields,item=t['item'],event=uuid.uuid4().hex,op=op,version=t['version'],rev=revision)
        if op=='reserve':x['event']=payload['event']
        import argparse
        return execute(argparse.Namespace(action='apply',arg=rd.dump(payload),sandbox=None,orca=opt.orca,precheck=False))
    if action=='workspace' and rd.maintenance.active(t):
        x.setdefault('branch',t['strategy']['branch'])
        x.setdefault('mode','write')
    if action=='build' and 'fromItem' in x:
        if 'select' not in x:x['select']={k:k for k in t['criteria']}
        if isinstance(x.get('select'),list):x['select']={k:k for k in x['select']}
        with contextlib.closing(sqlite3.connect((home/'state.sqlite').as_uri()+'?mode=ro',uri=True)) as db:
            prior=rd.casebook.selected(db,t,x)
        require(not set(prior['cases']).intersection(x.get('cases',{})),'新用例须用不同编号')
        x['cases']={**prior['cases'],**x.get('cases',{})}
    if action=='build' and rd.maintenance.active(t):
        require(False,'维护不走 build 或验收，绑定 workspace 后直接 dispatch 给一名开发工程师')
    if action=='build' and t.get('projectId') and x.get('verification','independent')=='independent':
        cases={**t.get('cases',{}),**x.get('cases',{})}
        require(set(c['ac'] for c in cases.values())==set(t['criteria']),'按验收项提供 cases，每项至少一条主路径，按风险增加用例')
    if action=='dispatch':
        require(x.get('role') in rd.SPECIALISTS,'请用在用岗位')
        require(not (x['role']==rd.QA and t['stage'] in ('build','fix') and not t.get('verification')),
                '独立测试先 verify 确定候选再 dispatch，未发送')
        require(len(x.get('note',''))<=1000,'派工说明超过 1000 字，删去 context 已有的用例、环境和工具模板；只传目标与边界')
        policy.safe(x.get('note'),1000)
        require(not t['jobs'].get(x.get('job')),'岗位在途，核对 next 和原消息，不重发')
        with contextlib.closing(sqlite3.connect((home/'state.sqlite').as_uri()+'?mode=ro',uri=True)) as db:
            sent=db.execute("SELECT 1 FROM events WHERE item=? AND json_extract(data,'$.op')='attach' AND json_extract(data,'$.job')=? LIMIT 1",(t['item'],x.get('job'))).fetchone()
            require(not sent or t.get('handoffs',{}).get(x['role'],{}).get('job')==x.get('job'),'该 job 已派过，先核对原回执。仅新一轮复验或明确补验使用新 job。')
        if x['role']==handoff.OPS:
            x.setdefault('environmentMode','read')
            require(t['stage'] in ('build','fix','diagnose'),'实施岗须先 build。已有运行信息只需复核，不必重派')
            require(not x.get('resources') and not x.get('dataMode'),'实施岗自动关联本机资源，去掉 resources 和 dataMode，更新时指定 environmentMode=exclusive')
    if action=='review':
        stored=t['jobs'].get(x.get('job'),{}).get('receipt')
        if stored and x.get('completed'):
            for k,value in stored.items():
                require(x.setdefault(k,value)==value,'原岗已登记回执，禁止重新转录或覆盖')
        if 'usage' in x:handoff.usage_text(x['usage'])
        j=t['jobs'].get(x.get('job'))
        if j and j.get('account') and 'accountStatus' not in x:
            require(False,'请按原岗位回执填 accountStatus：确认注销 logged-out，未登录 unused，未知 unknown，账号在线且未执行 online。不要猜测或打印账号。')
        require(j and j.get('ref') and j['ref']==x.get('ref') and x.get('confirmed') is True and type(x.get('completed')) is bool,
                '按原 job、ref 核实结束，传 confirmed=true 和 completed 布尔值')
    if action=='decide':
        require(x.get('candidate') and x['candidate']==t.get('candidate'),'按本轮实际 candidate 裁决')
        require(x.get('reviewed') is True,'核实实际证据后传 reviewed=true')
        x['evidence']=summary(t,x.get('evidence'))
        x.setdefault('independent',not bool(t.get('verification')))
        if x.get('result')=='PASS':
            require(not handoff.gaps(t),'缺少用例证据 '+rd.dump(handoff.gaps(t)))
            if t.get('cases'):
                require(set(c['ac'] for c in t['cases'].values())==set(t['criteria']),'仍有验收项未定义用例，核对本轮范围')
                if not x.get('observations'):
                    obs={}
                    for key,c in t['cases'].items():
                        row=t['caseReport']['results'][key]
                        dim={'ui':'flow','api':'logic','data':'logic'}.get(row['via'],'result')
                        parts=obs.setdefault(c['ac'],{})
                        parts[dim]=(parts.get(dim,'')+' '+key+' '+row['actual']+' '+row['evidence']).strip()
                        if len(parts[dim])>500:parts[dim]='详见本次逐项实测回执 '+t['caseReport']['ref']
                    x['observations']=obs
            if t.get('cases') and set(c['ac'] for c in t['cases'].values())==set(t['criteria']):
                x.setdefault('passed',t['criteria'])
    if action=='verify' and t.get('workspace',{}).get('mode')=='runtime' and not x.get('runtimeDigest'):
        require(False,'纯运行验收需要 runtimeDigest，按实际被测组件版本计算 SHA256 后传入')
    if action=='finish':
        require(t['stage']=='done' and not t.get('externalClosure') and not t['jobs'] and not rd.waits(t) and
                not t.get('checkStop') and not t.get('handoffs') and not t.get('approval'),'尚未完成裁决或仍有在途资源')
        require(set(x)=={'note'},'只传已核实的结单摘要 note')
        note=policy.safe(summary(t,x['note']),500)
        me=coord.identity(opt.orca)[0]
        require(me['id']==t['coordinatorChat'] and not me.get('home'),'仅原协调聊天可结单')
        card=coord.cli(opt.orca,'bot','item','show',t['item'])['item']
        require(card['number']==t['item'] and card['chat']['id']==me['id'] and card['title']==t['title'],'原卡已变更')
        if card['status']!='done':
            require(card['status'] in ('in-progress','in_progress') and load(home,t['item'])['rev']==rev,'先核对原卡状态及版本')
            coord.cli(opt.orca,'bot','item','set',t['item'],'--expected-version',card['version'],'--status','done','--comment',note)
            card=coord.cli(opt.orca,'bot','item','show',t['item'])['item']
            require(card['status']=='done','核对原生卡状态，勿重复写评论')
        x={'nativeVersion':card['version']}
    out=apply(ACTIONS[action],x,rev)
    result={k:out[k] for k in ('queued','wake','ready','cardNotice','cardUpdate','reviewSignal','guideNotice','cleanupNotice','cleaned','tab') if k in out}
    if action=='plan' and not out.get('approval'):
        card=coord.cli(opt.orca,'bot','item','show',t['item'])['item']
        require(card['chat']['id']==t['coordinatorChat'] and card['title']==t['title'],'已计划，核实原卡身份')
        if card['status']=='planned' and not t.get('startedNative'):
            coord.cli(opt.orca,'bot','item','set',t['item'],'--expected-version',card['version'],'--status','in-progress','--comment',x['note'])
            card=coord.cli(opt.orca,'bot','item','show',t['item'])['item']
        if card['status'].replace('_','-')=='in-progress':apply('sync',dict(nativeVersion=card['version']),out['rev'])
    if action=='dispatch' and not out.get('queued'):
        try:result['delivery']=dispatch(opt.orca,t,x,out,apply)
        except (ValueError,KeyError,TypeError,OSError,coord.subprocess.SubprocessError) as exc:
            result['delivery']=dict(pending='保留预留。先查原消息及收件人，禁止重发',reason=getattr(exc,'code',type(exc).__name__),tag=x['event'][-10:])
    final=load(home,t['item'])
    if action=='finish' and final.get('requestRef'):
        result['replyHint']='核实以原 requestRef 关联回复入口一次，勿重复发送'
    return dict(status(final),**result)
