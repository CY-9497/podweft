"""Immutable delivery summaries in the existing ledger. No dependency on chat transcripts."""
import json,re
from pathlib import PureWindowsPath
import projects,routing_policy
from projects import require

COLUMNS=('summary','decisions','implementation','risks','nextSteps','module')
REF=re.compile(r'(?:事项|关联|续|源自|基于|前单)\s*#\s*(\d+)')
DOC=re.compile(r'[\w.-]{4,}\.(?:md|docx|pdf|html|xlsx)\b',re.I)
SENSITIVE=re.compile(r'(?i)bearer\s+|(?:密码|密钥|口令|password|passwd|cookie|token|authorization|secret|api[_-]?key)\s*[:=：]|sk-[\w-]{12}|://[^/\s]*@|https?://\S+\?')
IDENTITY=re.compile(r'(?i)\b(?:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|(?:msg|run|ctx)_[\w-]+)\b')

def clean(s,size=400):
    s=' '.join(str(s or '').split())
    if SENSITIVE.search(s):return '敏感字段已省略'
    s=IDENTITY.sub('',s)
    return re.sub(r'(?i)[a-z]:[\\/](?:[^\s,，;；]+[\\/])+([^\\/\s,，;；]+)',r'\1',s)[:size]

def extra(x):
    data=x.get('deliverySummary',{})
    require(isinstance(data,dict) and set(data)<=set(COLUMNS)|{'files'},'交付摘要字段无效')
    for k,v in data.items():
        if k=='files':
            require(isinstance(v,list) and len(v)<=16,'只交关键文件')
            for f in v:
                routing_policy.safe(f,240)
                p=PureWindowsPath(f)
                require(not p.anchor and '..' not in p.parts and not SENSITIVE.search(f),'交付文件请写仓库相对路径')
        else:
            routing_policy.safe(v,480)
            require(not SENSITIVE.search(v) and not IDENTITY.search(v),'摘要不写登录信息或会话标识')
    return data

def references(t):
    parents={t['relatedItem']} if t.get('relatedItem') else set()
    for s in [t.get('title',''),*t.get('strategy',{}).get('materials',{}).values()]:
        parents.update(int(n) for n in REF.findall(s))
    return sorted(n for n in parents if isinstance(n,int) and 0<n<t['item'])

def key(n,v):return f'delivery:{n}:{v}'

def record(db,t,x,ts,legacy=False):
    """Store only the finished version; a new iteration can clear current evidence."""
    n=t['item']
    v=x.get('version') or t['version']
    if not t.get('projectId') or projects.get(db,key(n,v)):return
    current=t.get('version')==v
    build=t.get('build',{}) if current else {}
    data=extra(x) if not legacy else {}
    state=x.get('result') or ('CANCELED' if x.get('op')=='cancel' else 'UNVERIFIED')
    summary=clean(data.get('summary') or x.get('evidence') or x.get('note'),480)
    checks=x.get('observations',{})
    lines=[clean(f"{k} · {', '.join(str(v) for v in rec.values())}",230)
           for k,rec in checks.items() if isinstance(rec,dict)]
    docs=list(dict.fromkeys(DOC.findall(summary)))
    row=dict(item=n,version=v,projectId=t['projectId'],title=clean(t['title'],150),at=ts,
        related=references(t),result=state,summary=summary,conditions=lines,
        scope=[clean(a,130) for a in (t.get('criteria',[]) if current else x.get('passed',[]))],
        mode=t.get('mode') if current else None,verification=t.get('verification',{}).get('kind') if current else None,
        head=build.get('head'),environment=build.get('environment'),validation=build.get('validation'),
        candidate=clean(x.get('candidate'),96),module=clean(t.get('topic'),96),legacy=legacy)
    for k in COLUMNS:
        if k in data:row[k]=clean(data[k],480)
    files=data.get('files',[]) or ([build['document']['file']] if 'document' in build else docs)
    row['files']=[clean(f,240) for f in files]
    if build.get('document'):row['documentHash']=build['document']['digest']
    if build.get('runtimeDigest'):row['runtimeDigest']=build['runtimeDigest']
    projects.put(db,key(n,v),row)

def index_prior(db):
    """Backfill exact observed outcomes, never synthesize PASS from a closed card."""
    tickets=projects.tickets(db)
    for n,ts,data in db.execute("SELECT item,ts,data FROM events WHERE json_extract(data,'$.op') IN ('verdict','cancel','release') ORDER BY rowid"):
        x=json.loads(data)
        if n not in tickets:continue
        t=tickets[n]
        if x['op']=='release' and not x.get('externalClosure'):continue
        if x['op']=='verdict' and x.get('result')!='PASS' and not (x.get('result')=='FAIL' and t.get('reportedFailures') and t['version']==x.get('version')):continue
        record(db,t,x,ts,True)

def versions(db,n):
    return sorted((json.loads(r[0]) for r in db.execute("SELECT data FROM config WHERE name LIKE ?",(f'delivery:{int(n)}:%',))),key=lambda a:a['version'])

def brief(db,n):
    v=versions(db,n)
    if not v:return {}
    a=v[-1]
    return {k:a[k] for k in ('item','version','result','module','mode','head','environment','summary','decisions','risks','implementation','files','nextSteps') if a.get(k)}

def terms(s):
    text=str(s).casefold()
    words=set(re.findall('[a-z][a-z0-9_-]{2,}',text))
    for phrase in re.findall('[\u4e00-\u9fff]{2,}',text):
        words.update(phrase[i:i+2] for i in range(len(phrase)-1))
    return words

def candidates(db,pid,x):
    """Rank same-project continuity clues, never merge on similarity alone."""
    title=x.get('title','')
    query=' '.join([title,x.get('topic',''),*x.get('materials',{}).values(),x.get('brief','')])
    files={f.casefold() for f in DOC.findall(query)}
    cited=set(int(n) for n in REF.findall(query))
    needles=terms(x.get('topic') or title)
    results=[]
    for n,t in projects.tickets(db).items():
        if t.get('projectId')!=pid:continue
        old=brief(db,n)
        linked=any(PureWindowsPath(k).name.casefold() in files for k in old.get('files',[]))
        common=terms(t['title']+' '+t.get('topic','')+' '+old.get('module','')) & needles
        topic=bool(x.get('topic') and x['topic']==t.get('topic'))
        if not (topic or linked or n in cited or len(common)>=3 or any(len(s)>4 for s in common)):continue
        reason='明确引用' if n in cited else '同一交付文件' if linked else '同主题' if topic else '内容相近'
        results.append(dict(item=n,version=t['version'],title=clean(t['title'],130),stage=t['stage'],
                            reason=reason,score=100*(n in cited)+90*linked+70*topic+min(len(common),40)))
    return sorted(results,key=lambda a:(-a['score'],-a['item']))

def link(db,t,x):
    if 'topic' in x:t['topic']=routing_policy.safe(x['topic'],96)
    if x.get('relatedItem'):
        other=projects.tickets(db).get(x['relatedItem'])
        require(other and other.get('projectId')==t.get('projectId') and other['item']<t['item'],'只关联本项目既有事项')
        t['relatedItem']=other['item']
    if x.get('independentRequired'):t['independentRequired']=True

def carry(db,t):
    if not t.get('projectId'):return {}
    for n in [t['item'],*reversed(references(t))]:
        if n!=t['item']:
            row=db.execute("SELECT json_extract(data,'$.projectId') FROM tickets WHERE id=?",(n,)).fetchone()
            if not row or row[0]!=t['projectId']:continue
        delivery=brief(db,n)
        if delivery and (n!=t['item'] or delivery['version']<t['version']):return delivery
    return {}

def decide(db,pid,x,live,caller):
    """Return a continuity decision. Only the original coordinator may reopen the ticket."""
    require(x.get('relation') in (None,'continue','independent','linked'),'关系须为 continue、independent 或 linked')
    if x.get('workType')=='maintenance':
        n=x.get('relatedItem')
        if not n:return
        require(projects.tickets(db).get(n,{}).get('projectId')==pid and pid,'维护原事项项目不匹配')
        return dict(link=n)
    if x.get('relation')=='independent':return
    n=x.get('relatedItem')
    if n is None:
        if x.get('smallBatch') and not x.get('relation'):return
        choices=candidates(db,pid,x)
        exact=[a for a in choices if a['reason'] in ('明确引用','同一交付文件','同主题')]
        if len(exact)==1 and x.get('relation') not in ('linked',) and (x.get('relation')=='continue'
                or x.get('workType') in ('research','amend') and exact[0]['reason']!='同主题'):
            n=exact[0]['item']
        elif choices:return dict(checkRelated=choices)
        else:
            require(not x.get('relation'),'未定位原单，请先核实项目与事项')
            return
    t=projects.tickets(db).get(n)
    require(t and t.get('projectId')==pid and pid,'核实关联单及项目')
    target=t.get('coordinatorChat')
    if x.get('relation')=='linked' or t['stage']=='canceled' or (live is not None and target not in live):
        if t['stage'] not in ('done','canceled') and x.get('relation')!='linked':
            return dict(recover=n,stage=t['stage'])
        return dict(link=n)
    if x.get('relation') is None and x.get('relatedItem') and x.get('workType') not in ('research','amend'):
        return dict(checkRelated=[dict(item=n,stage=t['stage'],title=t['title'])])
    if t['stage'] in ('paused','blocked','decision') or t.get('approval') or t.get('checkStop') or t.get('recoveryLimit'):
        return dict(hold=n,stage=t['stage'])
    if not target:return dict(checkRelated=[dict(item=n,stage=t['stage'])])
    return dict(continueItem=n,coordinatorChat=target,version=t['version'],stage=t['stage'],
                action='here' if caller==target else 'reopen' if t['stage']=='done' else 'follow')

def reopen(t,x):
    if 'criteria' in x:
        import rd
        t['criteria']=rd.names(x,'criteria')
        for name in ('touches','checks','sourceImpact','jointReasons','assessment','comparison'):
            t.pop(name,None)
        t['checks']={}
    if 'workType' in x or 'materials' in x or 'exposure' in x:
        t['strategy']=routing_policy.route({**routing_policy.options(t.get('strategy',{})),**routing_policy.options(x)})
    if t.get('projectId') and ('size' in x or 'reviewMode' in x):
        import approval
        old=t.get('review',{})
        opts=dict(x,size=x.get('size',old.get('size','M')),hasUI=x.get('hasUI',old.get('hasUI',True)),
                  requiredSteps=list(dict.fromkeys(old.get('required',[])+x.get('requiredSteps',[]))))
        t['review']=approval.policy(opts)
    if x.get('independentRequired'):t['independentRequired']=True
    if t.get('mode')=='delivery' and 'workType' not in x and t.get('strategy',{}).get('workType')=='research':
        t['strategy']=routing_policy.route(dict(t['strategy'],workType='delivery'))
    for field in ('externalClosure','build','lastStep','waitingGrant'):
        t.pop(field,None)
