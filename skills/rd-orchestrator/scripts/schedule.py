"""Plan leases and persist notification intent inside the ticket transaction."""
import datetime as dt, json, time, uuid
import account_pool, projects
from projects import require

def native(db,n):
    if not db.execute("SELECT 1 FROM sqlite_master WHERE name='native'").fetchone():return {}
    row=db.execute('SELECT data,version FROM native WHERE id=?',(n,)).fetchone()
    return dict(json.loads(row[0]),nativeVersion=row[1]) if row else {}

def allowed(db,t):
    r=native(db,t['item'])
    if not r:return True
    if r.get('chat') and t.get('coordinatorChat') and t['coordinatorChat']!=r['chat']:return False
    if r['title']!=t['title'] or r['status'] in ('canceled','done','needs-you'):return False
    if r['status']=='planned' and t.get('startedNative'):return False
    if r['status']=='planned' and t.get('nativeVersion',r['nativeVersion'])<r['nativeVersion']:return False
    if r['status']=='waiting' and not (t.get('slotWait') or t.get('accountWait') or t.get('workspaceWait') or t.get('waitingGrant')):return False
    return True

def prerequisites(t,data):
    by_id={o['item']:o for o in data}
    return [n for n in t.get('dependsOn',[]) if by_id.get(n,{}).get('stage')!='done' or by_id[n].get('reportedFailures') or by_id[n].get('externalClosure')
            or t.get('dependencyVersions',{}).get(str(n))!=by_id[n]['version']]

def depend(t,x,data):
    targets=x['items']
    require(isinstance(targets,list) and all(type(i)==int for i in targets) and not t['jobs'],'依赖使用事项编号数组，先结束在途工作')
    by_id={o['item']:o for o in data}
    pending=list(targets)
    seen=set()
    while pending:
        i=pending.pop()
        require(i in by_id and i!=t['item'],'依赖不存在或形成循环')
        if i not in seen:
            seen.add(i)
            pending.extend(by_id[i].get('dependsOn',[]))
    t['dependsOn']=sorted(set(targets))
    t['dependencyVersions']={str(i):by_id[i]['version'] for i in targets}

def fences(data):
    return [[a for a in j['resources'] if not a.startswith(('slot:','account:'))]
            for t in data for j in t.get('checkStop',{}).values()]

def policy(db):
    return {'maxExecutors':3,'offerSeconds':180,'agingMinutes':30} | projects.config(db).get('policy',{})

def rank(t,w,p,ts):
    age=max(0,ts-w.get('since',ts))
    return max(0,int(t['priority'][1])-int(age//(60*p['agingMinutes']))),w.get('since',0),t['item']

def plan(db,data,extra=None):
    import rd
    p=policy(db)
    ts=time.time()
    running=[j['resources'] for t in data for j in t['jobs'].values()]
    slots=p['maxExecutors']-len(running)
    busy=running+fences(data)+[t['opsRunning']['resources'] for t in data if t.get('opsRunning')]
    blocked=account_pool.holds(db)
    candidates=[]
    for t in data:
        if t['stage'] in rd.HOLD|rd.CLOSED or t.get('checkStop') or t.get('recoveryLimit') or prerequisites(t,data):continue
        waits=rd.waits(t)
        if extra and extra[0]==t['item'] and extra[1] not in waits:waits[extra[1]]=extra[2]
        if not waits or not allowed(db,t):continue
        for job,w in waits.items():
            candidates.append((rank(t,w,p,ts),job,t,w))
    selected=[]
    for _,job,t,w in sorted(candidates,key=lambda a:(bool(a[3].get("deferred")),a[0],a[1])):
        if slots<=0:break
        r=list(w['resources'])
        account=None
        if w.get('pool'):
            try:free=account_pool.inventory(db).get(w['pool'],[])
            except (ValueError,OSError):continue
            account=next((a for a in free if a not in blocked and not any(a in b for b in busy)),None)
            if not account:continue
            r.append(account)
        if any(rd.overlap(a,b) for a in r for bag in busy for b in bag):continue
        selected.append((dict(item=t['item'],job=job,version=t['version'],coordinatorChat=t.get('coordinatorChat')),account))
        busy.append(r)
        slots-=1
    return selected

def request(db,data,t,x,job,role,resources):
    import rd
    old=rd.waits(t).get(job,{})
    for i,a in enumerate(resources):
        kind,part=a.split(':',1)
        host,sep,tail=part.partition('/')
        if kind in ('service','service-read') and host in policy(db).get('localHosts',[]) and sep:
            resources[i]=kind+':localhost/'+tail
    w=dict(role=role,resources=list(resources),note=rd.val(x,'note'),since=old.get('since',time.time()))
    for k in ('jointCheck','sharedLogic','environmentMode','chat','replacementReason','parentRef','dataMode','testData','buildTool','scope','include'):
        if k in x:w[k]=x[k]
    if 'accountPool' in x:
        w['pool']=x['accountPool']
        require(not any(a.startswith('account:') for a in resources),'不能重复指定身份')
        account_pool.allocate(db,data,w['pool'])
    choice=next((v for v in plan(db,data,(t['item'],job,w)) if v[0]['item']==t['item'] and v[0]['job']==job),None)
    if not choice:
        t.setdefault('accountWait' if 'pool' in w else 'slotWait',{})[job]=w
        t['next']='等待前置事项 '+str(prerequisites(t,data)) if prerequisites(t,data) else '等待执行名额或共享资源，释放后按原任务续派'
        return False,None
    if old:t['waitingGrant']=True
    return True,choice[1]

def pending(db):
    return [json.loads(row[0]) for row in db.execute("SELECT data FROM config WHERE name LIKE 'wake:%'")]

def notifications(db,before,after,local=None):
    """Unknown send outcomes stay visible and are never automatically replayed."""
    wake=[]
    existing=pending(db)
    for record in existing:
        if record['target'] not in after:db.execute('DELETE FROM config WHERE name=?',('wake:'+record['id'],))
    for dest in after:
        if dest in before or not dest['coordinatorChat'] or dest['item']==local:continue
        if any(r['target']==dest for r in existing):continue
        record=dict(id=uuid.uuid4().hex,target=dest,status='pending',since=time.time())
        projects.put(db,'wake:'+record['id'],record)
        wake.append(dest)
    return wake

def deliver(home,exe,dest):
    import ledger, coord
    with ledger.transaction(home) as db:
        r=next((r for r in pending(db) if r['target']==dest and r['status']=='pending'),None)
        if not r:return '已由其他事件处理'
        r['status']='verify'
        key='wake:'+r['id']
        projects.put(db,key,r)
    answer=coord.signal(exe,dest)
    with ledger.transaction(home) as db:
        if projects.get(db,key):
            r['status']='sent'
            projects.put(db,key,r)
    return answer

def reconcile(db):
    """Called only by real manager turns. Expire stale offers, not live jobs."""
    import rd
    data=rd.rows(db)
    before=rd.available(db,data)
    for r in pending(db):
        if r['status']!='sent' or time.time()-r['since']<policy(db)['offerSeconds']:continue
        dst=r['target']
        t=next((t for t in data if t['item']==dst['item']),None)
        if not t:continue
        w=rd.waits(t).get(dst['job'])
        if w and not w.get('deferred'):
            w.update(since=time.time(),deferred=True)
            db.execute('UPDATE tickets SET data=? WHERE id=?',(rd.dump(t),t['item']))
            r['status']='verify'
            projects.put(db,'wake:'+r['id'],r)
    notifications(db,before,rd.available(db,data))
    return pending(db)
