"""Business acceptance and component handoffs, scoped to a ticket."""
import re
import delivery
from projects import require
from routing_policy import safe

OPS='实施运维工程师'
CHANNELS={'ui','api','data','manual','source','mock','ops'}

def define(t,x):
    if 'cases' not in x:return
    cases=x['cases']
    require(isinstance(cases,dict) and cases,'用例按稳定编号提供')
    for key,c in cases.items():
        safe(key,64)
        require(isinstance(c,dict) and set(c)=={'ac','via','action','expect'} and
                c['ac'] in t['criteria']  ,'用例需要 ac、via、action、expect 并关联本批验收项')
        require(c['via'] in CHANNELS,key+' 的 via 可选 '+', '.join(sorted(CHANNELS)))
        safe(c['action']);safe(c['expect'])
        if key in t.get('cases',{}):require(t['cases'][key]==c,'已冻结的用例变更走需求变更')
    t.setdefault('cases',{}).update(cases)
    for ac,checks in t.get('checks',{}).items():
        if 'flow' in checks and t.get('review',{}).get('hasUI') and any(c['ac']==ac for c in t['cases'].values()):
            require(any(c['ac']==ac and c['via']=='ui' for c in t['cases'].values()),ac+' 缺少页面操作用例')

def prepare(t,x):
    define(t,x)
    if 'channels' not in x:return
    require(not t.get('history') and not t.get('caseReport') and not t.get('verification')
            and t['stage']=='build' and t.get('strategy',{}).get('workType')=='verify',
            '仅首次只读核查候选前可更正结果项渠道')
    safe(x.get('channelReason'))
    for key,via in x['channels'].items():
        c=t.get('cases',{}).get(key)
        require(c and t.get('checks',{}).get(c['ac'])==['result'] and via in ('ops','manual'),
                '仅更正运维或人工核查的结果项，不能替代页面、逻辑或布局实测')
        c['via']=via

def usage_text(value):
    require(isinstance(value,str),'usage 需要脱敏操作说明文本')
    return safe(value,len(value))

def record(t,j,x):
    import rd
    if 'usage' in x:
        require(j['role'] in rd.ENGINEERS and t['stage'] in ('build','fix') and j.get('ref')
                and x.get('completed'),'操作提示仅随已完成的开发回执传递')
        t.setdefault('usage',{})[j['role']]=dict(text=usage_text(x['usage']),ac=j.get('scope') or t['criteria'])
    results=x.get('results')
    if results is not None:
        require(j['role']==rd.assignment(t) and (t['stage']=='test' or t.get('verification')) and
                x.get('completed') and j.get('ref'),'仅本轮实际验收回执可登记用例')
        require(isinstance(results,dict) and results and set(results)<=set(t.get('cases',{})),'用例编号不属于本轮')
        for key,row in results.items():
            require(isinstance(row,dict) and set(row)=={'via','status','actual','evidence'} and row['via'] in CHANNELS and
                    row['status'] in ('PASS','FAIL','BLOCKED','UNTESTED'),key+' 需带 via、status、actual、evidence')
            safe(row['actual'],500);safe(row['evidence'],500)
        old=t.get('caseReport',{})
        prev={}
        if (j.get('after') and old.get('observed')==j['after'] and old.get('version')==t['version']
                and old.get('candidate')==t.get('candidate') and old.get('role')==j['role']
                and old.get('ref')==t.get('testRef') and t['stage']=='test'):
            prev={k:v for k,v in old['results'].items() if v['status']=='PASS' and k in t['cases'] and v['via']==t['cases'][k]['via']}
        retried={}
        if old.get('candidate')==t.get('candidate') and old.get('version')==t['version']:
            retried={**old.get('retested',{}),**{k:old['results'][k]['status'] for k in results if k in old.get('results',{})}}
        t['caseReport']=dict(retested=retried,ref=j['ref'],version=t['version'],candidate=t.get('candidate'),role=j['role'],
            observed=j.get('after'),results={**prev,**results},
            refs={k:(j['ref'] if k in results else old['refs'][k]) for k in set(prev)|set(results)})
    if 'fixture' in x:
        data=x['fixture']
        prefix=j.get('testData',{}).get('prefix')
        require(results and prefix and isinstance(data,dict) and set(data)=={'name','method','retained','note'}
                and data['method'] in ('copy','new') and type(data['retained']) is bool
                and safe(data['name'],180).startswith(prefix+'-'),'只登记本轮前缀的副本或独立新建对象，填写 name、method、retained 和 note')
        safe(data['note'],400)
        require(data['method']!='copy' or j['testData'].get('copyFrom'),'未指定复制来源')
        t['caseReport']['fixture']=data
    import devcheck
    updates=x.get('services')
    if updates is not None:require(isinstance(updates,dict) and updates,'services 按组件填写')
    devcheck.record(t,j,x)
    if updates is None:
        require(not (j.get('role')==OPS and j.get('environmentMode')=='exclusive' and x.get('completed')),
                '实施岗更新或复用后请附 services 回执。若阻塞请按实际停止状态登记')
        return
    require(j['role'] in rd.ENGINEERS|{OPS} and t['stage'] in ('build','fix') and
            j.get('environmentMode') in ('read','exclusive') and j.get('ref') and x.get('completed') and t.get('projectId'),
            '仅本项目已绑定环境的开发或实施岗可登记已核实的本机运行版本')
    for component,r in updates.items():
        safe(component,70)
        require(isinstance(r,dict) and set(r)<={'action','head','version','pid','health','state'} and
                r.get('action') in ('started','restarted','hot','reused','stopped','failed','observed'),
                component+' 需 action、pid、health、state 和实际 head 或独立 version')
        if j['environmentMode']=='read' or j.get('jointCheck'):require(r['action'] in ('observed','reused','failed'),'只读诊断不能登记服务更新')
        state=r.get('state','unknown')
        require(state in ('ready','degraded','down','unknown'),component+' state 需 ready/degraded/down/unknown')
        ended=r['action'] in ('stopped','failed')
        if ended:require(state!='ready','停止或失败不能标就绪')
        if 'head' in r:require(r['head']==t['workspace']['head'],component+' 版本不符，记录实际 version 并报告差异')
        if 'version' in r:safe(r['version'],180)
        require(ended or r.get('head') or r.get('version'),component+' 需要实际版本依据')
        safe(r.get('health'),500)
        pid=r.get('pid')
        require((ended and pid is None) or (type(pid) is int and 0<pid<2**32),component+' 需要实际 pid')
        stamp=None if ended else delivery.process_stamp(pid)
        require(stamp or ended,'进程已退出，先核实运行结果')
        t.setdefault('services',{})[component]=dict(r,state=state,stamp=stamp,ref=j['ref'],environment=t['environment'],at=rd.now())

def services(t):
    out={}
    for k,r in t.get('services',{}).items():
        live=False
        if r['stamp'] and r['environment']==t.get('environment') and (not r.get('head') or r['head']==t.get('workspace',{}).get('head')):
            try:live=delivery.process_stamp(r['pid'])==r['stamp']
            except OSError:pass
        state=r.get('state','unknown')
        if re.search(r'(?i)\b(?:DOWN|503|OUT_OF_SERVICE)\b',r['health']):state='down'
        advice='先核对版本、健康和影响范围，禁止直接重启'
        if live and state=='ready':advice='核对当前就绪及实际产物一致后复用'
        out[k]=dict(r,state=state,advice=advice)
    return out

def gaps(t):
    report=t.get('caseReport',{})
    ref=t.get('testRef') if t['stage']=='test' else t.get('inlineProof',{}).get('ref')
    results=report.get('results',{}) if ref and report.get('ref')==ref and report.get('version')==t['version'] else {}
    missing={}
    for key,c in t.get('cases',{}).items():
        r=results.get(key,{})
        if r.get('status')!='PASS':missing[key]=r.get('status','缺结果')
        elif r['via']!=c['via']:missing[key]='需 '+c['via']+'，实测 '+r['via']
    return missing
