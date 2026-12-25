"""Read-only local projection. No account pool, chat text, model calls or schema changes."""
import contextlib, datetime as dt, gzip, json, os, re, sqlite3, subprocess, sys
from collections import Counter, defaultdict
from pathlib import Path
from uuid import UUID


LEAD='研发总负责人'
ROLES={LEAD,'需求分析师','架构师','前端工程师','后端工程师','测试工程师','文档工程师','实施运维工程师'}
STAGES=dict(queued='待安排',plan='方案',build='实施',test='验收',fix='修复',escalate='待裁定',diagnose='定位',
    integrate='集成',done='已完成',decision='待决定',blocked='阻塞',canceled='已取消',paused='暂停')
NATIVE={'done':'done','canceled':'canceled','in-progress':'native','needs-you':'decision','planned':'queued','waiting':'blocked'}
OPS=dict(new='受理需求',plan='确定方案',bind='关联运行',workspace='绑定工作区',append='追加小项',change='登记变更',
    revise='修订范围',candidate='提交候选',review='提交审批',answer='记录答复',build='进入实施',verdict='验收裁定',
    attach='派工',release='结束执行',escalation='执行异常',checked='核实现场',commit='本地提交',integrate='分支集成',
    transfer='移交协调',cleanup='回收工作区',decision='待决定',paused='暂停',blocked='阻塞',resume='恢复',
    independent='转独立验收',ruling='负责人裁定',route='确认修复人',cancel='取消',reopen='续办',checkpoint='进展',
    unqueue='退出排队',priority='调整优先级',depend='依赖变化',observe='运行观测',guides='更新约定')
UUID_RE=re.compile(r'^[0-9a-f-]{36}$',re.I)
def valid(x):
    try:return bool(isinstance(x,str) and UUID_RE.fullmatch(x) and str(UUID(x))==x.lower())
    except ValueError:return False

def text(s,n=120):
    s=' '.join(str(s or '').split())
    if re.search(r'(?i)(?:bearer\s|sk-[a-z0-9_-]{10}|(?:password|passwd|authorization|cookie|token|密码|密钥|api.?key)\s*[=:：]|https?://[^/\s]*@)',s):
        return '含敏感信息，已省略'
    return re.sub(r'(https?://[^\s?]+)\?\S+',r'\1',s)[:n]

# Only public, human-readable descriptions go into labels. Message keys stay local.
def display_text(s,limit):
    value=text(s,limit)
    value=re.sub(r'(?i)(?:[a-z]:[/\\]|file:///|/Users/|/home/)[^\s，。；]*','本地文件',value)
    value=re.sub(r'(?i)https?://[^\s，。；]+','链接',value)
    return re.sub(r'(?i)[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|(?:[a-z0-9_]+-)*[0-9a-f]{12,}|(?:msg|ctx|run|chat|dispatch|task)_[\w-]+','',value)

def task_title(s):
    # Preserve authored references and punctuation, without adding internal IDs.
    return ' '.join(display_text(s,None).split()) or '未命名事项'

def label(s,n=160):
    value=display_text(s,2400)
    value=re.sub(r'(?i)[（(]\s*(?:关联|续|来自|源)?\s*#\d+\s*[）)]','',value)
    value=re.sub(r'(?i)#\d+|(?<![a-z0-9])AC[-_]?\d+[a-z]?(?:[/、]\d+[a-z]?)*(?![a-z0-9])','',value)
    value=' '.join(value.split()).strip(' /·，,。；：-()（）')
    return value[:n].rstrip()+('…' if len(value)>n else '')

def read_only(path):
    con=sqlite3.connect(path.resolve().as_uri()+'?mode=ro',uri=True,timeout=.45)
    con.execute('PRAGMA query_only=ON')
    con.execute('BEGIN')
    return contextlib.closing(con)

def secs(a,b):
    try:return max(0,int((dt.datetime.fromisoformat(b)-dt.datetime.fromisoformat(a)).total_seconds()))
    except (TypeError,ValueError):return None

def ownership(t):
    chats={}
    def add(chat,role):
        if valid(chat):chats[chat]=role
    add(t.get('coordinatorChat'),LEAD)
    for chat in t.get('coordinatorHistory',[]):add(chat,LEAD)
    for role,chat in t.get('chats',{}).items():add(chat,role)
    return chats

def usage(root,links,focus=None,home=None,closed=None):
    from usage_store import combine,tool_counts
    """Join by provider thread ID only. Ignore ambiguous multi-chat threads."""
    if not links:return {},None
    datafile=root/'orca-codex-usage.json'
    stats={}; owners=defaultdict(set); ids=defaultdict(set)
    try:
        with read_only(root/'agent-session-domain.db') as con:
            columns={c[1] for c in con.execute('PRAGMA table_info(journal_items)')}
            for chat,key in con.execute('SELECT DISTINCT session_id,codex_thread_id FROM journal_items WHERE codex_thread_id IS NOT NULL'):
                if key:
                    owners[key].add(chat)
                    if chat in links and (focus is None or focus in links[chat]):ids[chat].add(key)
            for chat in links:
                if focus is not None and focus not in links[chat]:continue
                stats[chat]={'gap':'该会话没有可读取的 Orca 运行记录'}
                if len(links[chat])!=1:
                    stats[chat]['gap']='同一会话关联多个需求，暂不归属'
                elif {'kind','payload_json'}<=columns:
                    activity=con.execute("""SELECT COUNT(*), SUM(kind='tool-call'),SUM(kind='turn'),
                        MAX(CASE WHEN kind='turn' AND json_valid(payload_json) THEN
                            json_extract(payload_json,'$.body.contextUsage.used.usedTokens') END)
                        FROM journal_items WHERE session_id=? AND kind IN ('tool-call','turn')""",(chat,)).fetchone()
                    if activity[0]:
                        peak=activity[3] if isinstance(activity[3],int) else None
                        stats[chat].update(activity=dict(tools=activity[1],turns=activity[2],peak=peak),
                                           gap='已有活动记录，缺少 Codex 线程关联')
                        if home:stats[chat]['activity'].update(tool_counts(con,chat))
                if ids[chat] and len(links[chat])==1:
                    stats[chat]['gap']='已关联线程，Orca 用量缓存不可用'
                if not con.execute("select 1 from sqlite_master where name='agent_session_records'").fetchone():continue
                row=con.execute("""SELECT json_extract(record_json,'$.lastTurn.state'),json_extract(record_json,'$.lastTurn.outcome')
                    FROM agent_session_records WHERE session_id=?""",(chat,)).fetchone()
                if row:
                    stats[chat].update(state={'success':'上一轮已结束','failure':'上一轮失败','cancellation':'上一轮已取消'}.get(row[1],
                        '执行中' if row[0] in ('running','active') else '已关联'))
    except (OSError,sqlite3.Error):
        if not home:return {},None
        stats={};ids.clear();owners.clear()
    metrics={}
    try:
        raw=datafile.read_bytes()
        entries=json.loads(gzip.decompress(raw) if raw.startswith(b'\x1f\x8b') else raw)['sessions']
        metrics={v['sessionId']:v for v in entries if v['sessionId'] in owners}
    except (TypeError,AttributeError,ValueError,KeyError,EOFError,OSError):pass
    return combine(stats,links,focus,ids,owners,metrics,home,closed or {})

def current_proof(t):
    proof=t.get('assessment') or {}
    if t.get('stage') in ('plan','canceled') or not t.get('candidate'):return {}
    if proof.get('candidate')!=t['candidate'] or proof.get('version')!=t.get('version'):return {}
    if t.get('testRef') and proof.get('testRef')!=t['testRef']:return {}
    return proof

def trace(t,records,now,brief=False):
    """Preserve the ledger order, including different events in the same second.

    A reservation has no recipient yet. Only an attach creates a round. Releases
    must match the original ref and job, even after a job name is reused.
    The panel gets positional links within this item, never message references.
    """
    describe = (lambda value, limit: '') if brief else label
    timeline, flow, slots, runs, byref = [], [], {}, [], {}
    verdict=None
    empty=changes=retries=0
    chats=ownership(t)
    tester='测试工程师'
    latest_test=None
    repair=None
    stage='plan'
    def add(kind,ts,**kw):
        flow.append(dict(kind=kind,ts=ts,**kw))
        return len(flow)-1
    def attach(ts,a,ref,chat,partial=False):
        owner=a['role']
        if valid(chat):chats[chat]=owner
        else:chat=None
        if stage=='test' and owner==tester:task='复验' if repair else '测试'
        elif stage=='fix' and repair and owner==repair.get('owner'):task='修复'
        elif stage=='diagnose':task='定位'
        elif stage=='build':task='实施'
        else:task='协作任务'
        idx=add('send',ts,role=owner if brief else text(owner,26),chat=chat,task=task,
                note=describe(a.get('note'),210),partial=partial)
        if repair and task in ('修复','复验'):
            flow[idx]['cause']=repair['index']
        a.update(ref=ref,chat=chat,sent=ts,idx=idx)
        byref[ref]=a

    for ts,x in records:
        op=x.get('op');job=x.get('job');ref=x.get('ref')
        name=OPS.get(op);owner='';note='';info=''
        if op=='unqueue' and not slots.get(job,{}).get('ref'):slots.pop(job,None)
        if op=='reserve':
            owner=x.get('role','')
            if job in slots:
                if not slots[job].get('ref') and x.get('note'):slots[job]['note']=x['note']
                continue
            slots[job]=dict(role=owner,at=ts,ref='',note=x.get('note'))
            name='申请派工'
        if op=='attach':
            a=slots.get(job)
            if not a or a['ref'] or not ref or ref in byref:continue
            owner=a['role']
            attach(ts,a,ref,x.get('chat'))
            info=flow[-1]['task']
        if op=='release':
            a=slots.get(job)
            if not a or (a['ref'] or None)!=(ref or None) or x.get('confirmed') is False:continue
            if x.get('chat') and a.get('chat')!=x['chat']:continue
            del slots[job]
            owner=a['role'];info='未派出'
            if ref:
                complete=x.get('completed') is True and x.get('confirmed') is True
                explicit=x.get('completed') is False
                kind='reply' if complete else 'stopped' if explicit else 'unknown'
                name={'reply':'收到回执','stopped':'未交付','unknown':'结束执行'}[kind]
                info='' if complete or explicit else '未记录交付结论'
                add(kind,ts,send=a['idx'],note=describe(x.get('note') or x.get('evidence'),240))
                runs.append(dict(role=owner,chat=a.get('chat'),start=a['sent'],end=ts,
                   seconds=secs(a['sent'],ts),delay=secs(a['at'],a['sent']),complete=complete))
                if not complete:empty+=1
                if not explicit and stage=='test' and owner==tester:latest_test=a['idx']
        if op in ('escalation','checkpoint'):
            a=slots.get(job)
            if not a or (ref and a.get('ref')!=ref):continue
            owner=a['role']
            if op=='escalation' and a.get('ref'):
                add('alert',ts,send=a['idx'],note=describe(x.get('stopReason'),80))
            if op=='checkpoint':
                if timeline and timeline[-1]['op']==op and timeline[-1]['role']==owner:timeline.pop()
                note=describe(x.get('done'),100)
        if op in ('reopen','revise','candidate','integrate','reconcile-branch'):
            verdict=None
            latest_test=None
            if op!='candidate':repair=None
        if op=='candidate':
            stage='test'
            tester=x.get('tester') or '测试工程师'
        elif op in ('build','plan','reopen','revise'):
            stage='build' if op=='build' else 'plan'
        if op=='route' and repair and x.get('owner'):
            repair['owner']=x['owner'];stage='fix'
        if op=='verdict':
            verdict=x.get('result')
            info={'PASS':'通过','FAIL':'不通过','BLOCKED':'受阻'}.get(verdict,'待核实')
            pos=add('verdict',ts,send=latest_test,result=verdict,note=describe(x.get('evidence') or x.get('note'),200))
            if verdict=='FAIL':
                retries+=1
                repair=dict(index=pos,owner=x.get('owner'))
                stage='fix' if repair['owner'] else 'diagnose'
            elif verdict=='PASS':repair=None
            latest_test=None
        if op in ('change','append','revise'):changes+=1
        if op in ('candidate','build','review','checked','escalation','ruling','blocked','decision','answer','release','verdict'):
            note=describe(x.get('stopReason') or x.get('evidence') or x.get('note'),115)
        if name:timeline.append(dict(ts=ts,op=op,role=text(owner,26),name=name,info=info,note=note))
    for job,j in t.get('jobs',{}).items():
        ref=j.get('ref')
        if not ref:continue
        if ref not in byref:
            # Partial history, e.g. imported tickets. Do not animate guessed times.
            ts=j.get('since') or t.get('updated') or now
            attach(ts,dict(role=j['role'],at=ts),ref,j.get('chat'),partial=True)
        if j.get('attention') and not any(e['kind']=='alert' and e['send']==byref[ref]['idx'] for e in flow):
            add('alert',j['attention'].get('at') or t.get('updated') or now,send=byref[ref]['idx'],
                note=describe(j['attention'].get('stopReason'),80))
    assessment=current_proof(t)
    if t['stage']=='plan' or (t.get('assessment') and not assessment):verdict=None
    if t.get('reportedFailures'):verdict='FAIL'
    if t.get('externalClosure'):verdict=None;assessment={}
    if t['stage']=='canceled':verdict=None;assessment={}
    if t['stage'] in ('done','canceled'):
        for a in slots.values():
            if a.get('ref'):
                add('unknown',t.get('updated') or now,send=a['idx'],note='事项已结束，缺少对应回执。')
    return dict(roles=chats,timeline=timeline,runs=runs,outcome=assessment.get('result',verdict),
        unfinished=empty,changes=changes,fails=retries,flow=flow)


def project(t,h,metrics,now,native,brief=False):
    links=h['roles']; runs=h['runs']; people=[]; jobs=t.get('jobs',{})
    roles=dict.fromkeys([LEAD,*links.values(),*(j['role'] for j in jobs.values()),*(r['role'] for r in runs)])
    cached=0; covered=0; tokens=0; partial=False
    for role in (() if brief else roles):
        chats=[c for c,r in links.items() if r==role]
        if role==LEAD and not chats and not t.get('coordinatorChat'):continue
        for c in chats or [None]:
            m=metrics.get(c,{})
            u=m.get('usage')
            if u:
                covered+=1;tokens+=u['total'];cached=cached+u['cached'] if cached is not None and u['cached'] is not None else None;partial|=u['partial']
            running=[j for j in jobs.values() if j['role']==role and j.get('chat')==c and j.get('ref')]
            completed=[r for r in runs if r['role']==role and r.get('chat')==c]
            seconds=sum((r.get('seconds') or 0) for r in completed)
            people.append(dict(role=text(role,26),chat=c,openable=bool(c and role in ROLES and ownership(t).get(c)==role and c not in t.get('coordinatorHistory',[])),
                state='待核实' if any(j.get('attention') for j in running) else '在途' if running else m.get('state','历史派工'),
                retired=role not in ROLES and role!='Worker',usage=u,
                activity=m.get('activity'),gap='' if u else m.get('gap','无法读取 Orca 会话记录' if c else '未关联会话'),
                attempts=len(completed)+len(running),seconds=seconds,
                current=any(j.get('ref') for j in running),
                at=next((j['since'] for j in running if j.get('since')),None)))
    closed=t['stage'] in ('done','canceled')
    waits=list(t.get('slotWait',{}).values())+list(t.get('accountWait',{}).values())
    needs=t.get('approval',{})
    kind=t.get('verification',{}).get('label')
    goal=t.get('strategy',{}).get('label')
    checks=t.get('checks',{})
    proof=current_proof(t)
    issues=[text(j['role'])+' · '+text(j['attention'].get('stopReason') or '执行异常') for j in jobs.values() if j.get('attention')]
    for e in t.get('checkStop',{}).values():
        issues.append(text(e.get('role'))+' · 待核实中断现场')
    if t.get('recoveryLimit'):issues.append('已达接管上限，待负责人核实')
    if t.get('handoffs'):issues.append('中断已核实，待接管')
    cases=[dict(title=label(k,80),needs=checks.get(k,[]),observed={name:label(value,100) for name,value in proof.get('observations',{}).get(k,{}).items()},
        status='FAIL' if k in proof.get('failed',[]) else 'PASS' if k in proof.get('passed',[]) else '') for k in ([] if brief else t.get('criteria',[]))]
    resources=Counter(r.split(':',1)[0] for j in jobs.values() for r in j.get('resources',[]))
    for key in list(resources):
        if key not in ('file','service','service-read','account','data','build'):del resources[key]
    last=max([t.get('updated',''),h['timeline'][-1]['ts'] if h['timeline'] else ''])
    elapsed=secs(t.get('created'),t.get('updated') if closed else now)
    joint=defaultdict(list)
    if t.get('smallBatch'):
        for ac,areas in t.get('touches',{}).items():
            for area in areas:joint[area].append(ac)
        for path,items in t.get('sourceImpact',{}).items():
            if len(items)>1:joint['共同文件 · '+path.rsplit('/',1)[-1]].extend(items)
    reasons={label(k) for k,ids in joint.items() if len(set(ids))>1}|{label(k) for k in t.get('jointReasons',[])}
    return dict(item=t['item'],title=task_title(t['title']),project=label(t.get('project')),stage=t['stage'],
        created=t.get('created'),flow=h['flow'],coordinator=t.get('coordinatorChat'),
        phase='已结束·未验收' if t.get('externalClosure') else STAGES.get(t['stage'],'原生事项'),priority=t.get('priority',''),version=t.get('version'),
        updated=last,elapsed=elapsed,closed=closed,mode=kind or ('仅报告' if t.get('mode')=='report' else ''),
        route=goal,size=t.get('review',{}).get('size'),resources=dict(resources),candidate=bool(t.get('candidate')),
        wait=len(waits)+int(bool(t.get('workspaceWait'))),attention=bool(issues),issues=issues,
        approval=label(needs.get('summary')),next=label(t.get('next'),140),verdict=h['outcome'],
        execution='待核实' if issues else '在途' if any(j.get('ref') for j in jobs.values()) else '待派工' if jobs else '已结束' if closed else '无在途岗位',
        tickets=len(t.get('nextBatch',[])),rounds=t.get('rounds',0),batch=len(t.get('batches',[])),attempts=sum(e['kind']=='send' for e in h['flow']),
        fails=h['fails'],waitingRoles=[text(w.get('role')) for w in waits],unfinished=h['unfinished'],events=len(h['timeline']),changes=h['changes'],roles=people,
        history=h['timeline'][-75:][::-1],cases=cases[:50],caseCount=len(cases),
        joint={label(k):label(v) for k,v in proof.get('jointEvidence',{}).items()}|{k:'' for k in reasons if k not in proof.get('jointEvidence',{})},evidence=label(t.get('evidence'),170) if proof or (not t.get('assessment') and h['outcome']) else '',
        tokens=tokens if covered else None,cached=cached if covered else None,covered=covered,partial=partial,
        known=len(links),unlinked=sum(1 for r in runs if not r.get('chat')),dispatchSeconds=sum(r['delay'] or 0 for r in runs),
        active=sum(bool(j.get('ref')) for j in jobs.values()),native=native.get('status'),synced=bool(t.get('rev')==t.get('synced')))

def delivery_snapshots(db):
    if not db.execute("SELECT 1 FROM sqlite_master WHERE name='config'").fetchone():return []
    return [json.loads(v) for v, in db.execute("SELECT data FROM config WHERE name LIKE 'delivery:%'")]

def progression(tickets,events,summaries,n):
    current=tickets[n]
    pid=current.get('projectId')
    team={k:v for k,v in tickets.items() if v.get('projectId')==pid and (pid or k==n)}
    versions=defaultdict(dict)
    edges=defaultdict(set)
    for rec in summaries:
        k=rec.get('item')
        if k not in team or rec.get('projectId')!=pid:continue
        versions[k][rec['version']]=rec
        edges[k].update(rec.get('related',[]))
    for i,t in team.items():
        if t.get('relatedItem'):edges[i].add(t['relatedItem'])
        for s in [t.get('title',''),*t.get('strategy',{}).get('materials',{}).values()]:
            edges[i].update(map(int,re.findall(r'(?:事项|关联|续|源自|基于|前单)\s*#\s*(\d+)',s)))
        edges[i]={p for p in edges[i] if p in team and p<i}
        for at,x in events.get(i,[]):
            v=x.get('version') or 1
            if x['op']=='verdict' and x.get('result')=='PASS':
                versions[i].setdefault(v,dict(version=v,result='PASS',summary=x.get('evidence'),at=at))
            elif x['op']=='cancel' or x.get('externalClosure'):
                versions[i].setdefault(v,dict(version=v,result='CANCELED' if x['op']=='cancel' else 'UNVERIFIED',summary=x.get('note'),at=at))
    def walk(graph):
        found=set()
        stack=[n]
        while stack:
            for i in graph[stack.pop()]:
                if i not in found:
                    found.add(i)
                    stack.append(i)
        return found
    children=defaultdict(set)
    for i,parents in edges.items():
        for p in parents:children[p].add(i)
    past=walk(edges)
    future=walk(children)
    def info(i,relation):
        t=team[i]
        return dict(item=i,relation=relation,title=label(t.get('title'),115),
                    versions=len(versions[i]),at=t.get('created') or t.get('updated'))
    linked=[info(i,'前序') for i in sorted(past)]+[info(n,'本事项')]+[info(i,'后续') for i in sorted(future)]
    reasons={}
    for at,x in events.get(n,[]):
        if x['op'] in ('reopen','revise','change','answer') and x.get('version'):
            reasons[x['version']+1]=label(x.get('impact') or x.get('note') or x.get('summary'),180)
    history=[]
    for v in sorted(set(versions[n])|set(reasons)|{current.get('version') or 1}, reverse=True):
        if v>(current.get('version') or 1):continue
        d=versions[n].get(v,{})
        row=dict(version=v,at=d.get('at'),result=d.get('result'),reason=reasons.get(v),
                 design=d.get('verification')=='design',current=v==current.get('version'))
        for field in ('summary','decisions','implementation','risks','nextSteps','module','environment'):
            if d.get(field):
                visible=d[field]
                if d.get('candidate') and len(d['candidate'])>=5:visible=visible.replace(d['candidate'],'')
                visible=re.sub(r'（SHA256 [a-fA-F0-9…\. ]+）|^候选\s*=\s*','',visible)
                row[field]=label(visible,470)
        for field in ('files','scope','conditions'):
            row[field]=[s for s in (label(a,180) for a in d.get(field,[])) if s]
        history.append(row)
    return dict(links=linked,versions=history)

def fetch(dbpath,root,only=None,include_usage=True,brief=False):
    now=dt.datetime.now(dt.timezone.utc).isoformat()
    with read_only(dbpath) as db:
        tickets={n:json.loads(d) for n,d in db.execute('SELECT id,data FROM tickets')}
        native={n:json.loads(d) for n,d in db.execute('SELECT id,data FROM native')}
        outcomes=delivery_snapshots(db) if only is not None else []
        events=defaultdict(list)
        for n,ts,d in db.execute('SELECT item,ts,data FROM events ORDER BY rowid'):
            events[n].append((ts,json.loads(d)))
    for n,r in native.items():
        if n not in tickets:tickets[n]=dict(item=n,stage=NATIVE.get(r['status'],'native'),title=r['title'],
            updated=r['updated'],project='仅原生记录')
    traces={i:trace(t,events[i],now,brief or (only is not None and only!=i)) for i,t in tickets.items()}
    links=defaultdict(set)
    for i,h in traces.items():
        for cid in h['roles']:links[cid].add(i)
    closed={i:(t.get('created'),t.get('updated')) for i,t in tickets.items() if t['stage'] in ('done','canceled')}
    home=dbpath.parent.parent if dbpath.parent.name=='.orca-rd' else None
    metrics,at=usage(root,links,only,home,closed) if include_usage else ({},None)
    cards=[project(t,traces[i],metrics,now,native.get(i,{}),brief) for i,t in tickets.items() if only is None or i==only]
    if only is not None and cards:
        cards[0]['usageAt']=at
        cards[0]['evolution']=progression(tickets,events,outcomes,only)
    cards.sort(key=lambda t:t['updated'] or '',reverse=True)
    cards.sort(key=lambda t:t['closed'])
    return dict(asOf=now,usageAt=at,cards=cards)

def open_chat(home,exe,item,chat,keep=False):
    """Only focus a known, live, non-Home chat after an explicit click."""
    if not valid(chat) or type(item)!=int or item<=0:return False
    with read_only(home/'state.sqlite') as db:
        r=db.execute('SELECT data FROM tickets WHERE id=?',(item,)).fetchone()
        if not r:return False
        ticket=json.loads(r[0])
        if chat in ticket.get('coordinatorHistory',[]):return False
        role=ownership(ticket).get(chat)
    if role not in ROLES:return False
    def cli(*args):
        p=subprocess.run([str(exe),*args,'--environment','local','--json'],capture_output=True,timeout=7,
                         creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        if p.returncode:return {}
        return json.loads(p.stdout.decode('utf-8-sig')).get('result') or {}
    result=cli('bot','chats','--bot',role)
    if result.get('bot')!=role or not any(a['id']==chat and not a.get('home') and not a.get('closed') for a in result['chats']):return False
    opened=cli('bot','chats','open',chat,'--bot',role,'--focus')
    if not opened or opened.get('opened') is False:return False
    if keep:
        try:
            panel=cli('plugin','open','local.podweft','--panel','podweft')
            if not panel or panel.get('opened') is False:return 'panel-unavailable'
        except (OSError,subprocess.SubprocessError,ValueError):
            return 'panel-unavailable'
    return True

def main():
    home=Path.home()/'.orca-rd'
    base=Path(os.environ['APPDATA']) if 'APPDATA' in os.environ else Path.home()/'AppData/Roaming'
    local=Path(os.environ['LOCALAPPDATA']) if 'LOCALAPPDATA' in os.environ else Path.home()/'AppData/Local'
    mode=sys.argv[1] if len(sys.argv)>1 else 'summary'
    if mode=='open':
        keep=len(sys.argv)>4 and sys.argv[4]=='keep'
        opened=open_chat(home,local/'Programs/orca/resources/bin/orca.exe',int(sys.argv[2]),sys.argv[3],keep)
        return {'opened':bool(opened),'restored':opened is True and keep}
    snapshot=fetch(home/'state.sqlite',base/'Orca',int(sys.argv[2]) if mode=='detail' else None,mode!='list')
    if mode=='summary':return {'items':len(snapshot['cards']),'usage':sum(c['covered'] for c in snapshot['cards'])}
    if mode=='detail':
        card=next((c for c in snapshot['cards'] if c['item']==int(sys.argv[2])),None)
        if card:card.update(asOf=snapshot['asOf'],usageAt=snapshot['usageAt'])
        return card
    if mode!='list':raise ValueError('mode')
    snapshot['count']=len(snapshot['cards'])
    fields=('item','title','project','stage','phase','active','closed','attention','updated','attempts','elapsed')
    snapshot['cards']=[dict({k:c[k] for k in fields},approval=bool(c['approval'])) for c in snapshot['cards'][:350]]
    return snapshot
if __name__=='__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    print(json.dumps(main(),ensure_ascii=False,separators=(',',':')))

