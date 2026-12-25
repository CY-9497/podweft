"""Small pure functions shared by intake, dispatch, evidence and the local desk."""
import re
from projects import require
from recovery import SENSITIVE

FIELDS = ('materials', 'workType', 'exposure')
DOCUMENTS = ('requirements','prototype','sql','contract','architecture','plan','baseline')
ENTRIES = dict(scope='澄清目标与验收范围', gap='核对已有需求与缺口', prototype='核对原型和交互',
    mapping='核对字段与接口映射',plan='补齐代码实施计划',implement='核对现有计划后实施',
    diagnose='复现和定位',measure='测量基线与瓶颈',verify='直接核实候选并实测',
    maintenance='本地 Git 维护，直接派一名开发岗',research='先做只读方案比较',amend='只核对原单差异')
VIEWS = {'需求分析师': ('requirements','prototype','baseline'),
         '前端工程师': ('requirements','prototype','contract','plan','baseline'),
         '后端工程师': ('requirements','sql','contract','plan','baseline'),
         '测试工程师': ('requirements','prototype','sql','contract','baseline'),
         '文档工程师': ('requirements','prototype','contract','baseline')}
OUTPUT = {'前端工程师':'交互与布局、实际请求和可见结果','后端工程师':'契约、数据和必要边界的实测结果',
          '需求分析师':'范围、可观察验收项和剩余问题','架构师':'依据、取舍、落点、验证与回退',
          '文档工程师':'与已验版本一致的交付位置','测试工程师':'同版逐项预期与实际，合并所有已知阻塞点'}

def safe(v, n=300):
    require(isinstance(v,str) and 0 < len(v.strip()) <= n and not SENSITIVE.search(v)
            and not re.search(r'(?i)(?:[?&]\S+=|sk-[A-Za-z0-9_-]{12,})',v),'请用脱敏短文本或本地材料位置')
    return v.strip()

def options(x):
    fields=FIELDS+(('operation','branch','newBranch') if x.get('workType')=='maintenance' else ())
    return {k:x[k] for k in fields if k in x}

def route(x):
    docs=x.get('materials',{})
    require(isinstance(docs,dict) and set(docs)<=set(DOCUMENTS),'材料类型不在支持范围')
    docs={k:safe(v,480) for k,v in docs.items()}
    kind=x.get('workType','delivery')
    risk=x.get('exposure','normal')
    require(kind in ('delivery','diagnose','measure','verify','research','amend','maintenance') and
            risk in ('low','normal','high'),'核实工作类型及影响范围')
    if kind=='maintenance':
        require(x.get('operation') in ('history','createBranch','inspect') and not x.get('smallBatch') and
                risk!='high' and not x.get('independentRequired'),'维护仅支持本地历史整理、从当前 HEAD 新建分支或核查')
        result=dict(workType=kind,entry=kind,label=ENTRIES[kind],materials={},exposure=risk,
                    operation=x['operation'],branch=safe(x.get('branch'),150))
        if x['operation']=='createBranch':result['newBranch']=safe(x.get('newBranch'),150)
        return result
    entry=kind if kind!='delivery' else next((entry for k,entry in (
        ('plan','implement'),('architecture','plan'),('contract','mapping'),('sql','mapping'),
        ('prototype','prototype'),('requirements','gap')) if k in docs),'scope')
    return dict(workType=kind,exposure=risk,materials=docs,entry=entry,label=ENTRIES[entry])

def preview(x):
    import approval
    r=route(x)
    gates=approval.policy(x)
    size=gates['size']
    design=(r['workType']=='research' and x.get('documentOnly') is True and r['exposure']!='high'
            and not x.get('independentRequired') and not x.get('smallBatch') and x.get('risk')!='high')
    independent=not design and (r['exposure']=='high' or size in ('L','XL') or bool(x.get('independentRequired')))
    result=dict(**r,size=size,steps=gates['steps'],independent=independent,reuse=list(r['materials']))
    if design:result.update(verification='design',role='架构师',validation='source')
    return result

def plan(t,x):
    import handoff
    configure(t,x)
    handoff.define(t,x)
    reasons(t,x)
    if x.get('trial'):t['comparison']=compare(x['trial'])

def reasons(t,x):
    if 'jointReasons' in x:
        reasons=x['jointReasons']
        require(isinstance(reasons,list) and reasons,'关联验证填写实际影响点')
        t['jointReasons']=sorted(set(t.get('jointReasons',[]))|{safe(k,120) for k in reasons})

def configure(t,x,criteria=None):
    criteria=criteria or t['criteria']
    for key in ('checks','touches'):
        values=x.get(key,{})
        require(isinstance(values,dict) and set(values)<=set(criteria),'按本次验收编号登记 '+key)
        for ac,lst in values.items():
            require(isinstance(lst,list) and lst and all(isinstance(i,str) for i in lst),'验收维度或影响点需要非空数组')
            if key=='checks':require(set(lst)<={'logic','layout','flow','result'},'可用 logic、layout、flow 或 result')
            current=t.setdefault(key,{}).get(ac,[])
            if key=='checks' and current==['result']:current=[]
            t[key][ac]=list(dict.fromkeys([*current,*(safe(k,100) for k in lst)]))
    if 'checks' in t:
        for ac in criteria:t['checks'].setdefault(ac,['result'])

def begin(t,x):
    t['strategy']=route(x)
    require(not (x.get('smallBatch') and t['strategy']['exposure']=='high'),'高风险事项不加入小改合批')
    if x.get('intakeId') or 'checks' in x:t['checks']={}
    configure(t,x)

def reset(t,x,next_batch=False):
    t.pop('caseReport',None)
    t.pop('casePlan',None)
    t.pop('caseSource',None)
    t.pop('usage',None)
    for field in ('integration','sourceReason','developers','smoke','lastSmoke','regressions','navigation'):t.pop(field,None)
    if next_batch:t.pop('cases',None)
    elif 'cases' in t:t['cases']={k:v for k,v in t['cases'].items() if v['ac'] in t['criteria'] and v['ac'] not in x.get('affected',[])}
    for name in (('assessment','sourceImpact','jointReasons','comparison') if next_batch else ('assessment','comparison')):
        t.pop(name,None)
    if next_batch:
        for name in ('touches','checks'):t.pop(name,None)
        follow=t.pop('nextPolicy',{})
        t['strategy']=route(follow)
        if 'checks' in follow:t['checks']={}
        configure(t,follow,t['nextBatch'])
    else:
        if 'sourceImpact' in t:
            t['sourceImpact']={k:[a for a in ids if a in t['criteria']] for k,ids in t['sourceImpact'].items()}
        for key in ('touches','checks'):
            if key in t:t[key]={k:v for k,v in t[key].items() if k in t['criteria']}
        configure(t,x)

def extend(t,x,queued):
    target=t.setdefault('nextPolicy',{'checks':{}} if t.get('intakeId') else {}) if queued else t
    configure(target,x,x['criteria'])
    if 'checks' in target:
        for ac in (t['nextBatch'] if queued else t['criteria']):target['checks'].setdefault(ac,['result'])

def track_scope(t,j):
    if j.get('jointCheck') or not t.get('smallBatch') or t['stage'] not in ('build','fix') or not j.get('scope'):return
    for f in j['resources']:
        if f.startswith('file:'):
            ids=t.setdefault('sourceImpact',{}).setdefault(f,[])
            ids.extend(i for i in j['scope'] if i not in ids)

def joint(t):
    groups={}
    if t.get('smallBatch'):
        for ac,areas in t.get('touches',{}).items():
            for area in areas:groups.setdefault(area,[]).append(ac)
        for path,ids in t.get('sourceImpact',{}).items():
            if len(ids)>1:
                groups.setdefault('共同文件 · '+path.rsplit('/',1)[-1],[]).extend(ids)
    result={k:list(dict.fromkeys(v)) for k,v in groups.items() if len(set(v))>1}
    for k in t.get('jointReasons',[]):result[k]=list(t['criteria'])
    return result

def engine(t,role,config):
    size=t.get('review',{}).get('size')
    deep=(t['stage'] in ('diagnose','escalate') or t.get('rounds',0)>=2 or role=='架构师'
          or t.get('strategy',{}).get('workType')=='diagnose'
          or t.get('strategy',{}).get('exposure')=='high' or (size in ('L','XL') and t['stage']=='plan'))
    tier='deep' if deep else ('light' if size=='S' or role=='文档工程师' else 'standard')
    args=[]
    model=config.get('profiles',{}).get(tier) or {}
    if role=='Worker' and model.get('model'):
        require(re.fullmatch(r'[a-zA-Z0-9][\w.:/-]{0,120}',model['model']),'核对模型配置')
        args=['--model',model['model']]
        if model.get('effort'):
            require(re.fullmatch(r'[a-zA-Z0-9_-]{1,30}',str(model['effort'])),'核对推理级别')
            args+=['--effort',safe(model['effort'],32)]
    return dict(tier=tier,args=args,source='configured' if args else 'inherit')

def scope(t,x,role):
    ids=x.get('scope',t['criteria'])
    require(isinstance(ids,list) and ids and all(k in t['criteria'] for k in ids) and len(ids)==len(set(ids)),
            '派工范围超出本批验收项')
    if (t['stage']=='test' and role==t.get('tester')) or (t.get('verification') and role==t['verification']['role']):
        require(set(ids)==set(t['criteria']),'实测和自测须覆盖当前完整验收范围')
    return list(ids) if x.get('scope') else None

def limit_worker(x,parent):
    ids=parent.get('scope')
    if ids:
        require(set(x.setdefault('scope',ids))<=set(ids),'辅助步骤超出主岗验收范围')
    selected=parent.get('include', VIEWS.get(parent['role'],DOCUMENTS))
    require(set(x.get('include',[]))<=set(selected),'辅助步骤超出主岗材料范围')

def brief(t,j):
    ids=j.get('scope') or t['criteria']
    strategy=t.get('strategy',{})
    role=j['role']
    selected=j.get('include',VIEWS.get(role,DOCUMENTS))
    if role=='Worker' and 'include' not in j:selected=[]
    docs={k:v for k,v in strategy.get('materials',{}).items() if k in selected}
    result=dict(criteria=ids,materials=docs,goal=OUTPUT.get(role,'本次子步骤的事实与证据'),
                engine=j.get('engine',{}),stage=t['stage'],
                operations='Jenkins/K8s 只读。需更新先交本单负责人逐次询问用户。')
    if strategy.get('workType')=='maintenance':
        result.update(goal='原生 Git 仅按授权维护，保留索引与本地修改，不改业务、不推送、不切分支。回传实际 HEAD、提交清单及一致性证据。',
                      maintenance={k:v for k,v in t['maintenance'].items() if k!='index'})
        return result
    if role in ('前端工程师','后端工程师') and t['stage'] in ('build','fix') and t.get('workspace',{}).get('mode')=='write':
        result['commit']='有提交授权时由本岗在 release 前用 rd.py commit <ref> 按功能分批本地提交，限定本岗文件。单岗自测先完成前后观测。'
        result['local']='本机项目更新无需另问。按派工独占环境后按需启停，回传版本、主路径实测和未验项。联调复用本单原岗。'
    import handoff
    if role==handoff.OPS:
        result['goal']='本机组件先核版本、进程、健康和现有回执，只更新有差异的组件。按 context-manager 回传 services。远程只读。'
        result['materials']={}
    if t.get('services'):result['services']=handoff.services(t)
    if t.get('cases') and role!=handoff.OPS:
        result['cases']={k:v for k,v in t['cases'].items() if v['ac'] in ids}
    if j.get('accountPool'):
        result['loginRule']='仅在内存使用本次已分配身份，禁止输出账号池、登录参数和表单值。无法安全填充则报告阻塞。'
    if role=='测试工程师' and t['stage']=='test':
        usage={k:v['text'] for k,v in t.get('usage',{}).items() if set(ids).intersection(v['ac'])}
        if usage:result['usage']=usage
        elif t.get('caseSource',{}).get('usage'):result['usage']=t['caseSource']['usage']
        result['goal']='按用例先走真实主路径，回传操作、预期、实际和证据。默认黑盒，阻塞先反馈，源码定位交开发岗。页面必验动作缺证不得报通过。'
    if role in ('前端工程师','测试工程师'):
        result['browser']='涉及网页才用。遵守项目指定工具和账号池。普通页面优先 Orca 内置浏览器，固定 --page，按需独立 Profile，用完回收。不重建浏览器框架。'
    review=t.get('review',{})
    awaiting=next((s for s in review.get('steps',()) if s not in review.get('accepted',{})),None)
    if (t['stage']=='plan' and role=='前端工程师' and
        (awaiting in ('prototype','experience') or
         (not review.get('steps') and strategy.get('workType','delivery') in ('delivery','amend')
          and ('prototype' in docs or review.get('hasUI'))))):
        result['prototype']=dict(runner='原型自检优先 Orca 原生命令，项目指定工具优先。',
            steps='如需制作原型，实际点击主路径，核对关键结果、明显错位和控制台后直接交用户确认。按明确要求补查，不写测试套件、不派测试。',
            guide='~/.agents/skills/prototype-design/SKILL.md')
        if 'include' not in j and 'architecture' in strategy.get('materials',{}):
            result['materials']['architecture']=strategy['materials']['architecture']
    if t.get('checks'):result['checks']={k:t['checks'].get(k,['result']) for k in ids}
    if t['stage'] in ('test','fix','diagnose') and t.get('repair'):
        failed=t['repair']['failed']
        result['focus']=[k for k in ids if k in failed or any(k in g and set(g)&set(failed) for g in joint(t).values())]
    if t['stage'] in ('test','fix') or t.get('verification'):
        groups={k:v for k,v in joint(t).items() if set(v)&set(ids)}
        if groups:result['joint']=groups
    import devcheck
    devcheck.brief(t,j,result)
    return result

def compact(t,j,out):
    out.update(brief(t,j))
    if 'workspace' in out:
        out['workspace']={k:v for k,v in out['workspace'].items() if k in ('kind','path','mode','branch','head','base')}
    if 'skillVersion' in out:
        out['skillVersion']={k:v for k,v in out['skillVersion'].items() if k!='files'}
    out['instruction']=j.get('instruction') or j.get('checkpoint',{}).get('next','')
    return out

def assess(t,x):
    outcome=x['result']
    actual=x.get('observations',{})
    union=x.get('jointEvidence',{})
    require(isinstance(actual,dict) and isinstance(union,dict),'按验收编号和关联点提供证据')
    needed=t.get('checks',{})
    groups=joint(t)
    require(set(actual)<=set(t['criteria']) and set(union)<=set(groups),'证据不属于本轮验收范围')
    for key,entries in actual.items():
        require(isinstance(entries,dict) and entries and set(entries)<={'logic','layout','flow','result'},'验收维度不正确')
        for v in entries.values():safe(v,500)
    for v in union.values():safe(v,500)
    if outcome=='PASS':
        for key,checks in needed.items():
            required=set(checks)-{'result'}
            require(required<=set(actual.get(key,{})),f'{key} 尚缺 '+','.join(sorted(required-set(actual.get(key,{})))))
            if len(needed)>1 and not required:require(key in actual,f'{key} 缺可核实结果')
        require(set(groups)==set(union),'待补本轮关联验证 · '+'、'.join(set(groups)-set(union)))
    passed,failed=x.get('passed',[]),x.get('failed',[])
    require(isinstance(passed,list) and isinstance(failed,list) and set(passed+failed)<=set(t['criteria']),'核对本批验收编号')
    require(not set(passed)&set(failed),'同一项不能同时通过和失败')
    t['assessment']=dict(result=outcome,candidate=t['candidate'],version=t['version'],testRef=t.get('testRef'),
        observations=actual,jointEvidence=union,failed=x.get('failed',[]),passed=x.get('passed',[]))

def compare(x):
    metrics,opts=x.get('metrics'),x.get('options')
    require(isinstance(metrics,list) and 1<=len(metrics)<=6 and isinstance(opts,list) and len(opts)==2,
            '小试只比较两个可行方案和 1 至 6 个可测维度')
    weights=[m['weight'] for m in metrics]
    require(all(type(w)==int and 0<w<=100 for w in weights) and len({safe(m['name']) for m in metrics})==len(metrics),
            '维度名称须唯一、权重为 1 至 100 整数')
    scores={}
    for option in opts:
        s=option['scores']
        require(isinstance(s,list) and len(s)==len(weights) and all(type(v)==int and 1<=v<=5 for v in s),'按相同量表打分 1 至 5')
        safe(option['proof'])
        scores[safe(option['name'],64)]=sum(a*b for a,b in zip(s,weights))
    require(len(scores)==2,'请给两个不同的方案')
    return dict(scores=scores,preferred=max(scores,key=scores.get) if len(set(scores.values()))>1 else None)

