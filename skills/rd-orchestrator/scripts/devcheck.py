"""Developer handoff and smoke checks, separate from independent acceptance."""
from pathlib import Path
from projects import require
from routing_policy import safe

FRONT='前端工程师'
BACK='后端工程师'
ROLES={FRONT,BACK}

def eligible(t):
    return (t.get('mode')=='delivery' and t.get('workspace',{}).get('mode')=='write'
            and t.get('stage') in ('build','fix') and not t.get('verification')
            and t.get('strategy',{}).get('workType') not in ('verify','research','maintenance'))

def configure(t,x):
    if 'integration' not in x:return
    kind=x['integration']
    require(kind in ('ui','api','source') and t.get('workspace',{}).get('mode')=='write' and
            x.get('verification','independent')=='independent','integration 仅用于独立验收前的代码任务，填 ui、api 或 source')
    require(kind!='api' or not any(c['via']=='ui' for c in t.get('cases',{}).values()),'有页面用例时由前端牵头')
    if kind=='source':
        t['sourceReason']=safe(x.get('sourceReason'))
        require(not any(c['via'] in ('ui','api') for c in t.get('cases',{}).values()),'真实页面或接口用例不能降为纯源码验证')
    t['integration']=kind

def kind(t):
    via={c['via'] for c in t.get('cases',{}).values()}
    if 'ui' in via:return 'ui'
    if 'api' in via:return 'ui' if t.get('integration')=='ui' else 'api'
    if t.get('integration'):return t['integration']
    if via=={'source'}:return 'source'
    return 'ui' if FRONT in t.get('developers',{}) else 'api'

def owner(t):
    return FRONT if kind(t)=='ui' else BACK

def current(t):
    w=t['workspace']
    return dict(head=w['head'],version=t['version'],path=w.get('path'),environment=t['environment'],
                rounds=t['rounds'],criteria=list(t['criteria']),cases=sorted(t.get('cases',{})))

def fresh(t,*,check_artifacts=True):
    import delivery, projects
    p=t.get('smoke',{})
    if not p or p.get('baseline')!=current(t) or p['via']!=kind(t):return False
    values=p['observed'].get('components',[p['observed']])
    try:
        for c in values:
            if 'pid' in c and delivery.process_stamp(c['pid'])!=c.get('stamp'):return False
            if check_artifacts and 'artifact' in c and projects.digest([Path(c['artifact'])])!=c['digest']:return False
        return True
    except OSError:return False

def changed(t):
    w=t.get('workspace',{})
    return bool(t.get('developers') or (w.get('base') and w.get('head')!=t.get('batchBase',w['base'])))

def transfer_self(t):
    """If the task becomes independent, keep only a proven runtime check, never a QA verdict."""
    import delivery
    v=t.get('verification',{})
    if v.get('kind')!='self':return
    role=v['role']
    proof=t.get('inlineProof',{})
    if not proof:return
    t.setdefault('developers',{})[role]=dict(ref=proof['ref'],scope=t['criteria'],summary=proof['evidence'])
    o=proof['observed']
    if (v['validation']!='runtime' or role!=owner(t) or proof['rounds']!=t['rounds'] or
            proof['version']!=t['version'] or unfinished(t)):return
    results=t.get('caseReport',{}).get('results',{})
    if any(v['status']!='PASS' for v in results.values()):return
    if any(k not in results or results[k]['status']!='PASS' or results[k]['via']!=case['via']
           for k,case in t.get('cases',{}).items()):return
    w=t['workspace']
    path=Path(w['path'])
    code=o['code']
    if (delivery.changed_files(path,code['base'])-set(w.get('preserved',{}))!=set(code['files']) or
            delivery.file_states(path,code['files'])!=code['files']):return
    t['smoke']=dict(baseline=current(t),ref=proof['ref'],role=role,via=kind(t),
                    observed={k:v for k,v in o.items() if k!='code'},evidence=proof['evidence'])
    t['lastSmoke']=dict(status='同版自测',role=role,evidence=proof['evidence'],ref=proof['ref'])

def pending(t):
    return eligible(t) and changed(t) and kind(t)!='source' and not fresh(t)

def suggest(t):
    if (t['jobs'] or not pending(t) or t.get('checkStop') or t.get('handoffs') or
            t.get('slotWait') or t.get('accountWait') or t.get('workspaceWait') or
            (t['stage']=='fix' and t.get('repair') and not t['repair'].get('fixRef'))):return
    role=owner(t)
    gaps=unfinished(t)
    if gaps:return dict(action='dispatch',gaps=gaps,note='交原岗修复或补证，同名场景回传更正结果')
    if t.get('lastSmoke',{}).get('status') in ('FAIL','BLOCKED'):
        return dict(action='先修复或恢复环境',role=role,note='按失败层退原岗。条件变化后再 joint，附 correction。')
    if t.get('graph'):
        import task_graph
        ready=task_graph.preview(t).get('graph',{}).get('ready',[])
        if ready:return dict(action='核对就绪产物，开发齐备后 joint',ready=ready,role=role)
    return dict(role=role,chat=t.get('chats',{}).get(role,'new'),via=kind(t),head=t['workspace']['head'],
                action='joint',note='确认本轮开发交付齐备、服务就绪，再由原岗联调。缺陷先退原岗，不能冒充独立验收。')

def prepare(t,x,prior):
    if 'sharedLogic' in x:
        require(x['role'] in ROLES and type(x['sharedLogic']) is bool and t['stage'] in ('build','fix'),
                'sharedLogic 仅用于前后端开发')
    if not x.get('jointCheck'):return
    require(changed(t),
            '先核对本次开发交付，纯测试请按 verify 办理')
    import rd
    require(x['jointCheck'] is True and eligible(t) and pending(t) and x['role']==owner(t)
            and t.get('coordinatorChat') and not t['jobs'] and not t.get('checkStop')
            and not (set(rd.waits(t))-{x['job']}) and not x.get('parentRef') and not x.get('system')
            and not x.get('buildTool') and not x.get('sharedLogic'),'联调须待开发交付后由对应原岗单独实测，不改代码或构建')
    require(not t.get('repair') or t['stage']!='fix' or t['repair'].get('fixRef'),'先取得本轮修复回执')
    require(not unfinished(t),'公共逻辑回归未通过，请先交原岗处理')
    if t.get('lastSmoke',{}).get('status') in ('FAIL','BLOCKED') and not prior:
        require(x.get('correction'),'上轮未通过，先说明修复或环境变化 correction')
        safe(x['correction'])
    require(x.get('environmentMode','exclusive')=='exclusive','联调需独占已就绪的本地环境')
    require(x.get('dataMode') in (None,'read','write','create'),'核实联调数据范围')
    if not prior:
        require(x.get('chat',t.get('chats',{}).get(x['role'],'new'))==t.get('chats',{}).get(x['role'],'new'),
                '联调复用原岗聊天，技术中断走接管')
        require(all(rd.key(key).startswith(('data:','slot:','account:')) for key in x.get('resources',[])),
                '联调不分配文件、构建或契约写入')
    x['environmentMode']='exclusive'

def record(t,j,x):
    role=j['role']
    if x.get('navigation') is not None:
        require(role=='架构师' and j.get('ref') and x.get('completed'),'改动导航只接收架构师的交付')
        t['navigation']=safe(x['navigation'],3000)
    if x.get('services') and any(v.get('action') in ('started','restarted','hot','failed','stopped') or v.get('state') in ('down','degraded')
                                 for v in x['services'].values() if isinstance(v,dict)):t.pop('smoke',None)
    if not x.get('completed') or not j.get('ref'):return
    if x.get('smokeStatus') is not None:require(j.get('jointCheck'),'只接收本次联调派工的状态')
    if j.get('jointCheck'):
        require(not any(k in x for k in ('usage','regression','results','sharedLogic')),'联调回执仅传 smokeStatus 和 evidence，不计独立结果')
        require(x.get('smokeStatus') in ('PASS','FAIL','BLOCKED'),'联调填 smokeStatus 和 evidence，未证实用 BLOCKED')
        status=x['smokeStatus']
        evidence=safe(x.get('evidence'),500)
        if status=='PASS':
            require(not any(not isinstance(r,dict) or r.get('state') in ('down','degraded') or r.get('action')=='failed' for r in (x.get('services') or {}).values()),
                    '本轮所需服务不可用时请按实际情况填 BLOCKED 或 FAIL')
            require(j.get('after') and j['after']==j.get('before') and j.get('smokeBaseline')==current(t)
                    and role==owner(t),'缺少同一提交、环境及进程的联调前后观测')
            t['smoke']=dict(baseline=current(t),ref=j['ref'],role=role,via=kind(t),observed=j['after'],evidence=evidence)
        else:t.pop('smoke',None)
        t['lastSmoke']=dict(status=status,role=role,evidence=evidence,ref=j['ref'])
        return
    if role not in ROLES or t['stage'] not in ('build','fix') or t.get('workspace',{}).get('mode')!='write':return
    if j.get('sharedLogic') or x.get('sharedLogic') or 'regression' in x:
        rows=x.get('regression')
        require(isinstance(rows,list) and len(rows)>=2,'公共逻辑需列本次行为和至少一种相邻调用或原有行为')
        for r in rows:
            require(isinstance(r,dict) and set(r)=={'scenario','expect','actual','status'} and
                    r['status'] in ('PASS','FAIL','BLOCKED'),'逐项填 scenario、expect、actual、status')
            for field in ('scenario','expect','actual'):safe(r[field],400)
        require(len({r['scenario'].strip() for r in rows})==len(rows),'各行要代表不同业务意图')
        prev=t.setdefault('regressions',{}).get(role,[])
        merged={r['scenario'].strip():r for r in prev+rows}
        t['regressions'][role]=list(merged.values())
    if unfinished(t):t.pop('inlineProof',None)
    if eligible(t):
        t.pop('smoke',None)
        t.pop('lastSmoke',None)
        t.setdefault('developers',{})[role]=dict(ref=j['ref'],summary=safe(x.get('evidence') or x['note'],1000),
                commits=j.get('commits',[]),scope=j.get('scope') or t['criteria'])

def unfinished(t):
    return [r['scenario'] for rows in t.get('regressions',{}).values() for r in rows if r['status']!='PASS']

def candidate(t,x):
    require(not unfinished(t),'公共逻辑回归尚未通过：'+'、'.join(unfinished(t)))
    explicit=t.get('integration') in ('ui','api')
    planned=t.get('intakeId') and any(c['via'] in ('ui','api') for c in t.get('cases',{}).values())
    if eligible(t) and (explicit or planned):require(changed(t),'先完成本次开发交付。纯验收请走 verify 任务')
    if eligible(t) and changed(t):
        via=kind(t)
        if via=='source':
            require(x.get('validation','runtime')=='source','纯源码任务需明确 source')
        elif x.get('validation','runtime')=='runtime' or t.get('integration') or any(
                c['via'] in ('ui','api') for c in t.get('cases',{}).values()):
            require(x.get('validation','runtime')=='runtime' and fresh(t),'先用 act joint 派'+owner(t)+'完成当前版本真实联调，再独立验收')

def brief(t,j,result):
    role=j['role']
    if role=='架构师':
        result['navigationHint']='跨端设计按需在原稿列入口、调用链、既有能力、责任边界、相邻回归、未决点，回执附 navigation。'
    if role not in ROLES:return
    if t.get('navigation'):result['navigation']=t['navigation']
    if j.get('jointCheck'):
        result.pop('commit',None)
        result.pop('local',None)
        result['jointCheck']=dict(via=kind(t),baseline=j['smokeBaseline'],handoff=t.get('developers',{}),
                                  usage={k:v['text'] for k,v in t.get('usage',{}).items()})
        result['goal']='先核服务与提交一致，再实测最短主路径。使用本次 ref 登记 observe before/after，回传 smokeStatus 与 evidence。不得改代码、重启或替代 QA。'
    elif t['stage'] in ('build','fix'):
        result['validationHint']='先定向验证，交付按项目门禁补齐。公共逻辑变更按业务意图列 regression，单个缺陷不能代替相邻回归。'
        failed=[r['scenario'] for r in t.get('regressions',{}).get(role,[]) if r['status']!='PASS']
        if failed:result['regressionGaps']=failed
        if j.get('sharedLogic') or failed:result['regressionRequired']=True
