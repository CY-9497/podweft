"""Local recovery state. The Orca coordinator verifies liveness and authorizes the next step."""
import datetime as dt
import json
import re
import account_pool

MAX_RECOVERIES=2
PLACEMENT_FIELDS=('jointCheck','sharedLogic','environmentMode','dataMode','testData','buildTool','scope','include')
REASONS={'chat-unavailable','process-exited','context-full','transport-restored'}
SENSITIVE=re.compile(r'(?i)(?:bearer\s+\S+|(?:password|passwd|cookie|token|authorization|api[_-]?key|密码|口令)\s*[:=：]|https?://[^/\s]*@)')

def check(expr,err):
    if not expr:raise ValueError(err)

def progress(t,x,ts):
    fields={'op','event','version','rev','item','job','ref','done','next','sideEffects','evidence'}
    check(not set(x)-fields,'检查点仅接受简明进展字段')
    a=t['jobs'].get(x.get('job'))
    check(a and a['ref'] and a['ref']==x.get('ref'),'非在途派工，不能更新检查点')
    entry={}
    for k in ['done','next','sideEffects','evidence']:
        if k=='evidence' and k not in x:continue
        v=x.get(k)
        check(isinstance(v,str) and 0<len(v.strip())<=400 and not SENSITIVE.search(v),'检查点须为脱敏短文本，填写 done、next、sideEffects，可附 evidence')
        check(not re.search(r'\?{3,}|\ufffd',v),'检查点疑似编码丢失，按 context-manager 用 UTF-8 重记本条进度，不要重发业务请求')
        entry[k]=v.strip()
    a['checkpoint']=dict(entry,at=ts)
    a['progressAt']=ts
    a.pop('attention',None)

def record_stop(t,key,j):
    fields=('role','ref','chat','before','after','smokeBaseline','resources','accountPool','checkpoint','account','attempts','taskId','parentRef',*PLACEMENT_FIELDS)
    t.setdefault('checkStop',{})[key]={k:j[k] for k in fields if k in j}

def recover(t,x,job,stop):
    check(t['stage'] in {'plan','build','diagnose','fix','test'},'暂停期间不能自动接管')
    check(x['recover'] in REASONS,'仅限已核实的技术中断，授权、安全限制或结果未知请单独处理')
    check(not x.get('completed'),'已完成的任务不能另派接管')
    check(stop.get('resources'),'缺少原资源记录，先核对原派工')
    check(bool(x.get('note','').strip()),'先核实实际落盘和副作用')
    role=stop['role']
    if stop.get('attempts',0)>=MAX_RECOVERIES:
        t.setdefault('recoveryLimit',{})[role]=dict(job=job,ref=stop['ref'])
        t.update(next='连续技术接管已达上限，请负责人核实并报告，不再自动派工')
        if not t['jobs']:
            t.update(previous=t['stage'],stage='decision')
        return
    carry={k:stop[k] for k in ('ref','checkpoint','accountPool','taskId','parentRef',*PLACEMENT_FIELDS) if k in stop}
    resources=[a for a in stop['resources'] if a!=stop.get('account')]
    t.setdefault('handoffs',{})[role]=dict(carry,job=job,role=role,
         resources=resources,attempts=stop.get('attempts',0)+1,reason=x['recover'],
         chat='new' if stop.get('chat') else None,verified=x['note'])

def resume_fields(t,x,role,job):
    h=t.get('handoffs',{}).get(role)
    check(role not in t.get('recoveryLimit',{}),'技术接管达到上限，需要明确决定')
    check(not any(v['job']==job and r!=role for r,v in t.get('handoffs',{}).items()),'请按原岗位接管')
    if not h:return x
    check(h['job']==job,'技术接管沿用原任务号')
    x=dict(x)
    if h.get('parentRef'):
        check(x.setdefault('parentRef',h['parentRef'])==h['parentRef'],'辅助任务接管不得更换岗位派工')
    if h['chat']:
        check(x.get('chat','new')=='new','技术接管请另开同岗位聊天')
        x.update(chat='new',replacementReason=h['reason'])
    else:
        check('chat' not in x,'Worker 在原 Task 按 Orca 的重试规则续跑')
    for field in PLACEMENT_FIELDS:
        if field in h:
            check(x.setdefault(field,h[field])==h[field],'技术接管必须保留原环境、数据与构建条件')
    if h.get('accountPool'):x.setdefault('accountPool',h['accountPool'])
    check(h.get('accountPool')==x.get('accountPool'),'不能更换原账号池')
    if h['resources']:
        x.setdefault('resources',h['resources'])
    return x

def attach(t,j):
    h=t.get('handoffs',{}).pop(j['role'],None)
    if h:
        if h.get('taskId'):
            check(j.get('taskId')==h['taskId'] and not j.get('chat'),'Worker 接管须关联原 Task')
        j['attempts']=h['attempts']
        j['previousRef']=h['ref']
        if h.get('checkpoint'):j['checkpoint']=h['checkpoint']
    if not t.get('handoffs'):t.pop('handoffs',None)

def handover(t):
    # A compact read model, not a replay of chat messages.
    return {k:t[k] for k in ('item','run','project','title','version','rev','stage','mode','criteria','candidate','tester','testRef',
        'owner','rounds','next','jobs','repair','lastStep','handoffs','recoveryLimit','checkStop','accountWait','slotWait',
        'coordinatorChat','parentChat','entryChat','chats','requestRef','intakeId','projectId','environment','workspace',
        'build','verification','inlineProof','skillVersion','dataScope','dependsOn','changes','temporary','coordinatorHistory','smallBatch','nextBatch','batches','workspaceWait','batchExtended','approval','review','decisions','defects','changeDraft','rulings','repairExtensions','strategy','assessment','checks','touches','sourceImpact','jointReasons','nextPolicy','comparison') if k in t}

def due(db,rows,now,claim=False):
    """Never read the message queue. Debounce unchanged cases and limit wake-ups."""
    ready=set(account_pool.ready(db,rows))
    out=[]
    for t in rows:
        stage=t['stage']
        if stage in {'done','canceled','decision','paused'}:continue
        if t.get('recoveryLimit') and not t['jobs']:continue
        jobs=t['jobs']
        age=lambda ts:max(0,int((now-dt.datetime.fromisoformat(ts)).total_seconds()))
        job_age={k:age(v.get('progressAt',v['since'])) for k,v in jobs.items()}
        slow=[k for k,v in job_age.items() if v>=300]
        if slow:
            reason='check-running' if max(job_age.values())<900 else 'check-environment'
        elif t['item'] in ready:
            reason='recheck-queue'
        elif jobs or age(t['updated'])<300:continue
        elif t.get('checkStop'):reason='verify-stop'
        elif stage=='blocked':reason='check-dependency'
        elif t.get('accountWait'):continue
        else:reason='check-coordinator'
        key='patrol:'+str(t['item'])
        saved=db.execute('SELECT data FROM config WHERE name=?',(key,)).fetchone()
        memo=json.loads(saved[0]) if saved else {}
        # Unrelated updates from a second job must not keep waking the model for a stalled one.
        signature=[t['version'],stage,[[k,jobs[k]['ref'],jobs[k].get('progressAt',jobs[k]['since'])] for k in sorted(slow)] or t['rev']]
        if memo.get('signature')!=signature:memo={}
        count=memo.get('count',0)
        if count>=2 or (count and age(memo['at'])<600):continue
        if claim:
            state=dict(signature=signature,count=count+1,at=now.isoformat())
            db.execute('INSERT OR REPLACE INTO config VALUES(?,?)',(key,json.dumps(state)))
        out.append(dict(item=t['item'],rev=t['rev'],reason=reason,staleJobs=slow,attempt=count+1))
    return out
