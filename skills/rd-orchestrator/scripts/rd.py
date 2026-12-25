"""Local coordination for the Orca R&D team. Python 3.11+, standard library only."""
import argparse, contextlib, datetime as dt, json, os, sqlite3, sys, tempfile
from uuid import UUID
from pathlib import Path
import git_maintenance as maintenance
import action_errors
import casebook
import handoff as work_receipt
import ledger, account_pool, recovery, projects, schedule, delivery, approval
import routing_policy as policy
import evolution, ops_guard, efficiency, task_graph, devcheck

ROOT = Path(__file__).resolve().parents[1]
PHASES = dict(integrate="待集成",queued="排队", plan="方案", build="开发", test="验收", fix="返工", diagnose="定位", escalate="负责人裁决",
              blocked="阻塞", paused="暂停", decision="待决策", done="完成", canceled="取消")
HOLD = {"blocked","paused","decision"}
CLOSED = {"done","canceled"}
ENGINEERS={"前端工程师","后端工程师"}
QA="测试工程师"
SPECIALISTS=ENGINEERS|{QA,work_receipt.OPS,"需求分析师","架构师","文档工程师"}
def need(expr, message):
    if not expr:
        raise ValueError(message)

def val(x, k, n=200):
    if k=="note" and n==200:n=1000
    v=x.get(k)
    need(isinstance(v,str) and 0<len(v.strip())<=n, f"{k} 必填，最多 {n} 字")
    return v.strip()

def names(x,k):
    entries=x.get(k)
    need(isinstance(entries,list) and entries and all(isinstance(a,str) and a.strip() for a in entries), f"{k} 需要非空字符串数组")
    out=[a.strip() for a in entries]
    need(len(set(out))==len(out),f"{k} 存在重复项")
    return out

def now():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")

def dump(x):
    return json.dumps(x,ensure_ascii=False,sort_keys=True)

def key(k):
    s=k.strip().replace("\\","/").rstrip("/").casefold()
    need(":" in s and ".." not in s.split("/") and s.split(":",1)[1].strip(),"资源须含类型和稳定标识")
    if s.startswith(("service:","service-read:")):
        kind,part=s.split(":",1)
        host,_,port=part.partition("/")
        if host in ("localhost","127.0.0.1","[::1]","::1"):s=kind+":localhost/"+port
    if s.startswith("account:"):
        need(len(s[8:].split("/"))==2 and all(z.strip() for z in s[8:].split("/")),"请使用认证域和稳定账号代号")
    if s.startswith("file:"):
        path=Path(s[5:])
        need(path.is_absolute(),"file 资源请用实际绝对路径，不能用相对名称或临时别名")
        s="file:"+path.resolve().as_posix().rstrip("/").casefold()
    return s

def overlap(a,b):
    if a.startswith("service-read:") and b.startswith("service-read:"):
        return False
    def service(v):
        return "service:"+v.removeprefix("service-read:") if v.startswith("service-read:") else v
    a,b=service(a),service(b)
    return a==b or a.startswith(b+"/") or b.startswith(a+"/")

def check_chat(t,role,chat,allrows,current):
    chat=str(UUID(chat.removeprefix("orca_session_id:")))
    need(not any(chat in (o.get("coordinatorChat"),o.get("parentChat"),o.get("entryChat")) for o in allrows),
         "负责人聊天不能用作专业执行聊天")
    need(not any(chat in o.get("usedChats",[]) for o in allrows if o["item"]!=t["item"]),
         "其他需求已使用此聊天，核实收件人，禁止继续派发")
    need(not any(j.get("chat")==chat or j.get("target")==chat for o in allrows for j in o["jobs"].values() if j is not current),
         "此聊天仍有在途派工")
    need(not any(k!=role and v==chat for k,v in t.get("chats",{}).items()),"不同角色不能共用聊天")
    return chat

def card(t):
    state=t["stage"]
    status={"queued":"planned","paused":"planned","blocked":"waiting","decision":"needs-you",
            "done":"done","canceled":"canceled"}.get(state,"in-progress")
    people="、".join(j["role"] for j in t["jobs"].values()) or t["owner"]
    phase="报告完成，产品未通过" if state=="done" and t.get("reportedFailures") else PHASES[state]
    if maintenance.active(t) and state=='plan':phase='本地 Git 维护'
    if t.get("externalClosure"):phase="原生结束 · 未判通过"
    if t.get("smallBatch"):
        phase+=f" · 本批 {len(t['criteria'])} 项 · 后续 {len(t.get('nextBatch',[]))} 项"
    if state in ('build','fix','test','done') and not t.get('externalClosure'):
        phase+=" · "+t.get("verification",{}).get("label","独立测试")
    if (waits(t) or t.get('workspaceWait')) and not t["jobs"] and state not in HOLD:status="waiting"
    label=f'{t["priority"]} · {phase} · {people} · 需求 v{t["version"]} · 返工 {t["rounds"]}'
    return {"status":status,"summary":label,"title":t["title"],"next":t["next"],"item":t["item"]}

def fresh(x,ts):
    criteria=names(x,"criteria")
    mode=x.get("mode","delivery")
    need(mode in {"delivery","report"},"mode 为 delivery 或 report")
    reason=val(x,"scopeReason") if mode=="report" else ""
    return dict(item=x["item"],title=val(x,"title",120),project=val(x,"project"),priority=x.get("priority","P2"),
                mode=mode,scopeReason=reason,
                criteria=criteria,stage="queued",version=1,rev=0,owner="研发总负责人",jobs={},rounds=0,
                causes={},candidate="",run="",evidence="",next="需求分析",created=ts,updated=ts,synced=0)

def assignment(t):
    step=t["stage"]
    r=t.get("repair",{})
    if step=="test":return t.get("tester",r.get("tester","测试工程师"))
    if step=="fix":return r.get("owner")
    if step=="diagnose":return "架构师"
    if step=="build":return t.get("verification",{}).get("role")

def next_step(t):
    step=t["stage"]
    r=t.get("repair",{})
    role=assignment(t)
    if t.get("checkStop") and step not in HOLD|CLOSED:
        return {"awaiting":"check-stop"}
    if delivery.pending_tree(t):return {"nextAction":"cleanup"}
    if step not in CLOSED:
        review=approval.intent(t)
        if review:return review
    if step in HOLD|CLOSED:return {}
    if t.get('workspaceWait'):return {'awaiting':'workspace'}
    attention=[k for k,j in t["jobs"].items() if j.get("attention")]
    if attention:return {"awaiting":"inspect-worker","inspect":attention}
    if t.get("recoveryLimit"):return {"awaiting":"decision"}
    if ops_guard.busy(t):
        return {'awaiting':'ops-result' if t.get('opsRunning') else 'ops-take','request':ops_guard.busy(t)['request']}
    if step=="escalate":return {"awaiting":"ruling"}
    for name,h in t.get("handoffs",{}).items():
        if h["job"] not in waits(t) and not any(j["role"]==name for j in t["jobs"].values()):
            return {"dispatch":dict(h,step="recover")}
    if t["jobs"] or waits(t):return {}
    check=devcheck.suggest(t)
    if check:return {'devCheck':check}
    if not role:return {}
    if step in ('build','fix') and devcheck.unfinished(t):
        return {'dispatch':dict(role=role,chat=t.get('chats',{}).get(role,'new'),failed=devcheck.unfinished(t),step=step)}
    proof=t.get("testRef") if step=="test" else (t.get("inlineProof") if step=="build" else r.get(step+"Ref"))
    if proof:
        return {"awaiting":{"test":"verdict","fix":"candidate","diagnose":"route","build":"candidate"}[step]}
    return {"dispatch":dict(role=role,chat=t.get("chats",{}).get(role,"new"),failed=r.get("failed",[]),step=step)}

def save_proof(t,job,completed):
    if job.get("jointCheck") or job.get("parentRef") or job["role"]!=assignment(t) or t["stage"]=="build":return
    stage=t["stage"]
    target=t if stage=="test" else t["repair"]
    target.pop(stage+"Ref",None)
    if completed:target[stage+"Ref"]=job["ref"]

def reset_check(t):
    for k in ("verification","inlineProof","testRef","runtimeProof","tester"):
        t.pop(k,None)

def engineer(x,t):
    role=val(x,"owner")
    if t.get("verification",{}).get("kind")=="design":
        need(role=="架构师","文档修订由原架构师处理")
    elif t.get("verification",{}).get("kind")=="runtime-edit":
        need(role==QA,"网页配置仅由原测试岗位在授权范围内调整")
    else:
        need(role in ENGINEERS,"主修人使用前端或后端岗位，全栈由其中一人兼任")
    return role

def route_failure(t,x):
    r=t["repair"]
    cause=val(x,"cause")
    owner=engineer(x,t)
    if t.get("verification") and t["verification"]["role"]!=owner:
        t.pop("verification")
    r.update(owner=owner,cause=cause)
    t["causes"][cause]=t["causes"].get(cause,0)+1
    if t['rounds']>=3:
        t.update(stage='decision',previous='escalate',owner='研发总负责人',next='返工次数耗尽，等待用户决策')
    elif t["causes"][cause]>=2 or any(t['defects'][k]['failures']>=2 for k in r.get('defects',[])):
        t.update(stage="escalate",owner="研发总负责人",next="本单负责人核对失败证据并裁决")
    else:
        approval.retry(t)
        t.update(stage="fix",rounds=t["rounds"]+1,owner=owner,next=val(x,"note"))

def waits(t):
    return {**t.get("slotWait",{}),**t.get("accountWait",{})}

def clear_wait(t,job):
    account_pool.clear_wait(t,job)
    t.get("slotWait",{}).pop(job,None)
    if not t.get("slotWait"):t.pop("slotWait",None)

def available(db,data):
    ready=[a for a,_ in schedule.plan(db,data)]
    seen=set()
    for t in data:
        pid=t.get("projectId")
        if t["stage"]!="integrate" or not pid or pid in seen or not schedule.allowed(db,t) or schedule.prerequisites(t,data):continue
        root=projects.config(db).get("projects",{}).get(pid,{}).get("root")
        if root and not delivery.holders(t,data,Path(root)):
            seen.add(pid)
            ready.append(dict(item=t["item"],version=t["version"],job="integrate",step="integrate",coordinatorChat=t["coordinatorChat"]))
    for t in data:
        req=t.get('workspaceWait')
        if t.get('projectId') in seen:continue
        if not req or t['stage'] in HOLD|CLOSED or not schedule.allowed(db,t) or schedule.prerequisites(t,data):continue
        root=projects.config(db).get('projects',{}).get(t['projectId'],{}).get('root')
        if not root:continue
        owners=delivery.holders(t,data,Path(root))
        if not owners or (req['mode']=='read' and not any(o['item'] in owners and o['workspace']['mode']=='write' for o in data)):
            seen.add(t['projectId'])
            ready.append(dict(item=t['item'],version=t['version'],job='workspace',step='workspace',coordinatorChat=t.get('coordinatorChat')))
    return ready

def append_small(t,x):
    need(t.get('smallBatch') and t.get('projectId')==x.get('projectId') and t['mode']=='delivery'
         and x.get('risk')=='low' and x.get('exposure')!='high' and not x.get('independentRequired')
         and t['stage'] not in HOLD|CLOSED and not t.get('checkStop') and not t.get('recoveryLimit'),
         '仅允许同项目、同授权、同验收边界的小项加入活动批次')
    added=names(x,'criteria')
    prior={a for b in t.get('batches',[]) for a in b['criteria']}
    need(not set(added)&(prior|set(t['criteria'])|set(t.get('nextBatch',[]))), '小项重复，请沿用原编号')
    early=t['stage'] in ('queued','plan') and not t['jobs'] and not waits(t)
    safe=(t['stage']=='build' and x.get('compatible') is True and not t.get('verification')
          and not t.get('candidate') and not t.get('handoffs') and not t.get('batchExtended')
          and not t.get('smoke') and not any(j.get('jointCheck') or j.get('before') or j.get('after') for j in t['jobs'].values())
          and not t.get('rounds') and t.get('workspace',{}).get('head')==t.get('batchBase',t.get('workspace',{}).get('base')))
    if (early or safe) and not t.get('nextBatch') and not x.get('defer'):
        t['criteria'].extend(added)
        policy.extend(t,x,False)
        if not early:t['batchExtended']=True
    else:
        t.setdefault('nextBatch',[]).extend(added)
        policy.extend(t,x,True)
    val(x,'note')

def advance_batch(t):
    if not t.get('smallBatch') or t['stage']!='done':return
    t.setdefault('batches',[]).append({k:t[k] for k in
        ('version','criteria','candidate','testRef','evidence','build','verification','runtimeProof','assessment','checks','touches') if k in t})
    if not t.get('nextBatch'):return
    reset_check(t)
    for k in ('build','batchExtended','lastStep','waitingGrant'):t.pop(k,None)
    if t.get('workspace'):t['batchBase']=t['workspace']['head']
    policy.reset(t,{},next_batch=True)
    t.update(criteria=t.pop('nextBatch'),stage='plan',version=t['version']+1,rounds=0,causes={},
             candidate='',evidence='',next='上一批已通过，在本卡继续下一批计划')

def apply(t,x,allrows,db):
    op=x["op"]
    s=t["stage"]
    jobs=t["jobs"]
    if op=="sync":
        t["synced"]=t["rev"]
        return
    if op=="new":
        return
    if op=='answer':
        need(x.get('verified') is True,'核实用户本人明确回复和材料版本')
        return approval.answer(t,x)
    if op=='graph':return task_graph.reset(t,x.get('nodes'))
    if op in ops_guard.OPS:return ops_guard.apply(db,t,x,allrows)
    if op=='review':return approval.review(t,x)
    if op=='change':return approval.delta(t,x)
    if op=='repair-review':
        need(s=='decision' and t.get('repair') and t['rounds']>=3 and t.get('previous')=='escalate','只有返工超限才提交新方案')
        return approval.start(t,x,'repair')
    if op=="reopen":
        need(x.get("workType")!="maintenance","Git 维护用独立关联单，无需重开研发任务")
        need(not jobs and not t.get('checkStop') and not waits(t),'有在途或未核实的结果，先核对')
        need(s=="done","只允许重新打开已验收的需求，取消后另建关联需求")
        mode=x.get("mode",t.get("mode","delivery"))
        need(mode in {"delivery","report"},"核实本次授权范围")
        if mode!=t.get("mode","delivery"):
            if t.get('projectId') and mode=='delivery' and x.get('workType')!='research':
                need('size' in x and 'hasUI' in x,'由报告进入实施先按本次授权重新判定规模和审批')
            t.update(mode=mode,scopeReason=val(x,"scopeReason"))
        if t.get('review',{}).get('steps'):
            t.setdefault('priorReviews',[]).append(t['review']['accepted'])
            t['review']['accepted']={}
        if t.get('maintenance'):
            t.setdefault('priorMaintenance',[]).append(t.pop('maintenance'))
            need('criteria' in x and 'size' in x and 'hasUI' in x,'维护后恢复研发，请按实际研发范围重新标明本次需求及规模')
        evolution.reopen(t,x)
        policy.reset(t,x)
        t.pop("reportedFailures",None)
        t.pop("reportGaps",None)
        t.pop("externalClosure",None)
        t.pop("repair",None)
        reset_check(t)
        t.update(stage="plan",version=t["version"]+1,candidate="",evidence="",rounds=0,causes={},owner="研发总负责人",next=val(x,"note"))
        return
    need(s not in CLOSED,"已关闭")
    if op=="append":return append_small(t,x)
    if op=="revise" and t.get('nextBatch'):
        need(not set(names(x,'criteria'))&set(t['nextBatch']),'不得把已排入下一批的项重复计入本批')
    if op=="priority":
        t["priority"]=val(x,"priority")
        return
    if op=="bind":
        run=val(x,"run")
        need(not t["run"] or t["run"]==run,"已有 Run")
        need(not any(o["item"]!=t["item"] and o["run"]==run for o in allrows),"Run 已绑定其他事项")
        t["run"]=run
        return
    if op=="unqueue":
        job=val(x,"job")
        need(job in waits(t),"没有对应排队项")
        clear_wait(t,job)
        t["next"]=val(x,"note")
        return
    if op=="checked":
        job=val(x,"job")
        need(job in t.get("checkStop",{}),"缺少对应中断记录")
        need(t["checkStop"][job]["ref"]==val(x,"ref"),"原派工引用不符")
        t["next"]=val(x,"note")
        if "recover" in x:
            recovery.recover(t,x,job,t["checkStop"][job])
        if x.get("completed") is True:
            need(s not in HOLD,"暂停或阻塞期间不得补记交付，恢复后重新核验")
            if t.get("verification") and s in {"build","fix"}:
                delivery.inline_release(t,t["checkStop"][job],x)
            work_receipt.record(t,t["checkStop"][job],x)
            save_proof(t,t["checkStop"][job],True)
        del t["checkStop"][job]
        if not t["checkStop"]:t.pop("checkStop")
        return
    if op=="depend":
        need(s in ("queued","plan","build","blocked"),"候选验收后先分析变更再调整依赖")
        schedule.depend(t,x,allrows)
        return
    if op=="reserve":
        need(s in {"plan","build","test","fix","diagnose"},"当前阶段不可派工，裁决由本单负责人处理")
        if "accountPool" in x:
            x=dict(x,accountPool=account_pool.canonical(val(x,"accountPool",350)))
        need(t["run"],"请先绑定实际 Run")
        job=val(x,"job")
        need(job not in jobs,"已占用任务编号")
        role=val(x,"role")
        if t.get("coordinatorChat"):
            need(role in SPECIALISTS or role=="Worker","仅向团队在用岗位派工，评审及裁决由本单负责人完成")
        if t.get("verification") and s in {"build","fix","test"}:
            need(role==assignment(t) and not t.get("inlineProof") and s!="test",
                 "单岗位任务复用原验收证据。范围扩大或需单独复验请先切回独立验收")
        need('testData' not in x,'testData 由调度器分配，独立新建测试数据用 dataMode=create')
        prior=waits(t).get(job) or t.get('handoffs',{}).get(role,{})
        for field in ('jointCheck','sharedLogic'):
            if prior and (field in prior or field in x):need(x.setdefault(field,prior.get(field,False))==prior.get(field,False),'排队或接管不可改变派工类型')
        devcheck.prepare(t,x,prior)
        creating=x.get('dataMode')=='create'
        if creating:
            need(t.get('projectId') and (x.get('jointCheck') or (role==QA and s=='test' and t.get('tester')==role and
                 t.get('build',{}).get('validation')=='runtime')) and not x.get('parentRef') and
                 not x.get('system') and x.get('environmentMode','exclusive')=='exclusive',
                 'dataMode=create 仅用于原岗联调或测试工程师独立运行验收，须独占环境。已有对象用 write 加实际 data 资源')
            x=dict(x,dataMode='write',environmentMode='exclusive')
        x=dict(recovery.resume_fields(t,x,role,job))
        oldWait=waits(t).get(job,{})
        for field in ("scope","include"):
            if field in oldWait:need(x.setdefault(field,oldWait[field])==oldWait[field],"请沿用排队时的派工范围")
        policy.scope(t,x,role)
        if "include" in x:need(isinstance(x["include"],list) and set(x["include"])<=set(policy.DOCUMENTS),"材料类型无效")
        for k in ("environmentMode","dataMode","buildTool","chat","replacementReason","parentRef"):
            if k in oldWait:x.setdefault(k,oldWait[k])
        if t.get("coordinatorChat"):
            if role=="Worker":
                parent=val(x,"parentRef")
                need("chat" not in x and role!=assignment(t) and
                     any(j.get("chat") and j["ref"]==parent for j in jobs.values()),
                     "辅助 Worker 需关联本单在途岗位聊天，不能代替主责岗位")
                need(not oldWait or oldWait.get("parentRef")==parent,"排队期间不能更换主派工")
                policy.limit_worker(x,next(j for j in jobs.values() if j.get("chat") and j["ref"]==parent))
            else:
                need("parentRef" not in x,"主责岗位须使用独立 Bot 聊天")
                x.setdefault("chat",t.get("chats",{}).get(role,"new"))
        if role==work_receipt.OPS:
            need(t.get('projectId') and s in ('build','fix','diagnose') and not t.get('verification')
                 and x.get('environmentMode') in ('read','exclusive') and not x.get('accountPool')
                 and not x.get('dataMode') and not x.get('resources') and not x.get('system')
                 and (not x.get('buildTool') or x['environmentMode']=='exclusive'),
                 '实施岗仅本机环境，使用 environmentMode=exclusive 或 read，不分配代码、账户、远程或数据写入')
        r=[key(a) for a in names(x,"resources")] if "resources" in x else [f"slot:{t['item']}/{job}"]
        if oldWait and "resources" not in x:r=oldWait["resources"].copy()
        prior=oldWait or t.get('handoffs',{}).get(role,{})
        if prior:
            need(not creating or prior.get('testData'),'接管或排队不能更换数据目标')
            if prior.get('testData'):x['testData']=prior['testData']
        if t.get('caseSource',{}).get('copyFrom') and role==QA and s=='test':
            need(creating or x.get('testData'),'复制只在 dataMode=create 的隔离测试中使用')
        if creating or x.get('testData'):
            delivery.isolate_test_data(t,x,r)
        r=delivery.resource_keys(db,t,x,r)
        handoff=t.get("handoffs",{}).get(role)
        if handoff:
            need(set(handoff["resources"])==set(r),"接管必须保留原资源边界")
        active=[(o["item"],a) for o in allrows for a in o["jobs"].values()]
        need(not any(k==job or stop["role"]==role for k,stop in t.get("checkStop",{}).items()),
             "先核实上次派工结果，用 checked 记录恢复依据")
        need(not any(num==t["item"] and j["role"]==role for num,j in active),"本需求该角色已有派工，请核对或等待释放")
        q=waits(t)
        need(not any(k!=job and w["role"]==role for k,w in q.items()),"该角色正在排队，先核实原任务")
        if job in q:
            w=q[job]
            if "resources" not in x:r=w["resources"].copy()
            need(w.get("pool")==x.get("accountPool") and w["role"]==role and set(w["resources"])==set(r),
                 "原排队条件已变，先核实并撤销旧排队")
        account_pool.direct(db,r)
        if t.get("coordinatorChat"):
            ok,account=schedule.request(db,allrows,t,x,job,role,r)
            if not ok:return
            if account:
                pool=x["accountPool"]
                r.append(account)
        elif "accountPool" in x:
            val(x,"note")
            need(not any(a.startswith("account:") for a in r),"不能同时指定账号和账号池")
            pool=val(x,"accountPool",350)
            account=account_pool.allocate(db,allrows,pool)
            if not account or len(active)>=schedule.policy(db)["maxExecutors"]:
                account_pool.wait(t,job,pool,role,r)
                t['accountWait'][job].update({k:x[k] for k in ('scope','include') if k in x})
                return
            r.append(account)
        for num,j in active:
            for a in r:
                for b in j["resources"]:
                    need(not overlap(a,b),f"资源 {a} 与事项 #{num} 的 {b} 冲突")
        need(len(active)<schedule.policy(db)["maxExecutors"],"执行名额已满，请排队")
        clear_wait(t,job)
        expected=task_graph.preview(t).get("graph",{}).get("ready",[])
        jobs[job]=dict(role=role,resources=r,ref="",since=now(),instruction=val(x,"note"),
                       engine=policy.engine(t,role,projects.config(db,'models') if role=='Worker' else {}))
        if role=="Worker" and t.get("coordinatorChat"):jobs[job]["parentRef"]=x["parentRef"].strip()
        if x.get('jointCheck'):jobs[job]['smokeBaseline']=devcheck.current(t)
        elif (role in ENGINEERS and s in ('build','fix') and t.get('workspace',{}).get('mode')=='write'
              and not maintenance.active(t)):jobs[job]['development']=True
        if job in expected:jobs[job]['graphReady']=True
        for field in recovery.PLACEMENT_FIELDS:
            if field in x:jobs[job][field]=x[field]
        jobs[job]["checkpoint"]=dict(at=now(),done="已登记，未确认执行",next=val(x,"note"),sideEffects="未核实")
        if "accountPool" in x:
            jobs[job].update(accountPool=pool,account=account)
        if "chat" in x:
            route=val(x,"chat")
            if route!="new":
                route=check_chat(t,role,route,allrows,jobs[job])
                need(t.get("chats",{}).get(role)==route,"未找到本需求的原聊天，请先核对路由")
            elif role in t.get("chats",{}):
                jobs[job]["replacementReason"]=val(x,"replacementReason")
            jobs[job]["target"]=route
        t["next"]=val(x,"note")
        return
    if op=="escalation":
        need(not set(x)-{"op","event","item","version","rev","run","job","taskId","ref","stopReason"},"异常事件只登记关联标识和原因，不收原始输出")
        a=jobs.get(val(x,"job"))
        need(a and "chat" not in a and a["ref"]==val(x,"ref") and val(x,"run")==t["run"] and
             val(x,"taskId")==a.get("taskId"),"非本次在途 Worker 事件，先核实原 Run、任务和派工")
        reason=val(x,"stopReason",64)
        need(reason.isascii() and reason.replace("_","").replace("-","").isalnum(),"无效的停止原因")
        a["attention"]=dict(event=x["event"],stopReason=reason,at=now())
        return
    if op in ("attach","release"):
        job=val(x,"job")
        need(job in jobs,"找不到该任务，核对旧回执")
        a=jobs[job]
        if op=="attach":
            ref=val(x,"ref")
            need(not a["ref"] and not any(j["ref"]==ref for o in allrows for j in o["jobs"].values()),"重复派工引用")
            if a.get("parentRef"):
                need("chat" not in x and "taskId" in x and not ref.startswith("msg_"),"辅助任务请关联真实 Task 和 Dispatch")
            elif t.get("coordinatorChat") and "target" in a:
                need(not ref.startswith(("ctx_","dispatch:")),"岗位派工必须关联原始 Bot 消息")
            if "chat" in x or "target" in a:
                role=a["role"]
                chat=check_chat(t,role,val(x,"chat"),allrows,a)
                routes=t.setdefault("chats",{})
                need(a.get("target","new") in ("new",chat),"回执目标与预留聊天不符")
                if a.get("target")=="new":
                    need(chat not in t.get("usedChats",[]),"新会话回执指向已用聊天，请核实真实收件人")
                if role in routes and routes[role]!=chat and not a.get("replacementReason"):
                    val(x,"replacementReason")
                routes[role]=a["chat"]=chat
                t["usedChats"]=sorted(set(t.get("usedChats",[]))|{chat})
            if "taskId" in x:
                need("chat" not in a,"定向 Bot 关联原消息，Worker 关联 Task")
                a["taskId"]=val(x,"taskId")
            t["attemptCount"]=t.get("attemptCount",0)+1
            a["ref"]=ref
            a["progressAt"]=now()
            policy.track_scope(t,a)
            recovery.attach(t,a)
            if not a.get("previousRef"):
                a["checkpoint"].update(at=now(),done="已派工，等待执行证据")
        else:
            need(a["ref"]==x.get("ref") and x.get("confirmed") is True,"核对派工引用及实际停止证据")
            if a.get("chat"):
                need(not any(child.get("parentRef")==a["ref"] for group in
                             (jobs,waits(t),t.get("checkStop",{}),t.get("handoffs",{})) for child in group.values()),
                     "先核实并结束关联辅助任务，再释放岗位派工")
            t["next"]=val(x,"note")
            completed=x.get("completed",False)
            need(type(completed)==bool and (not completed or a["ref"]),"交付必须有实际派工引用和布尔完成标记")
            if completed and t.get("build",{}).get("validation")=="runtime" and s=="test" and a["role"]==t["tester"]:
                need(a.get("after") and a["after"]==a.get("before"),"缺少本次运行验收的前后观测，未完成请如实停操")
                t["runtimeProof"]=dict(ref=a["ref"],observed=a["after"],candidate=t["candidate"])
            if completed and t.get("verification") and s in {"build","fix"}:
                delivery.inline_release(t,a,x)
            if completed and a.get('receipt'):
                need(all(x.get(k)==v for k,v in a['receipt'].items()),'必须沿用原测试岗已登记的逐项回执')
            if completed and s=='test' and a['role']==QA and casebook.required(t):
                need(casebook.valid(t) and x.get('results'),'需已冻结用例和逐项 results，未执行用 UNTESTED')
            work_receipt.record(t,a,x)
            account_pool.release(db,t,a,x)
            if a["ref"] and not completed and not (a.get("accountPool") and x.get("accountStatus")=="online"):
                recovery.record_stop(t,job,a)
            if a["ref"]:
                t["lastStep"]=dict(job=job,role=a["role"],ref=a["ref"],stage=s,candidate=t["candidate"],
                    checkpoint=a.get("checkpoint"),completed=completed,note=t["next"])
            save_proof(t,a,completed)
            if completed and s=='test' and a['role']==QA and casebook.required(t):
                t['caseReport']['file']=casebook.publish(db,t,True)
            del jobs[job]
        return
    if op=="note":
        t["next"]=val(x,"note")
        if "owner" in x:t["owner"]=val(x,"owner")
        return
    need(not jobs,"仍有在途执行，请核实停止并释放后再切换阶段")
    if op=="cancel":
        need(not t.get("checkStop"),"先核实副作用，不能通过取消提前释放资源")
        t.pop("slotWait",None)
        t.pop("handoffs",None)
        t.pop("recoveryLimit",None)
        t.pop("accountWait",None)
        t.pop("checkStop",None)
        t.pop("workspaceWait",None)
        t.pop('approval',None)
        t.update(stage="canceled",next=val(x,"note"))
        return
    if op=="resume":
        need(s in HOLD,"当前状态无需恢复")
        if t.get("recoveryLimit"):
            val(x,"userDecision")
            t.pop("recoveryLimit")
        need(not (t.get("repair") and t["rounds"]>=3 and not t.get('extraRepair') and t["previous"]=="escalate"),"返工已用完，请提交新方案由用户决定是否再试一次或取消")
        need(not t.get("checkStop"),"请先逐项 checked 核实停止现场")
        t.update(stage=t.pop("previous"),next=val(x,"note"))
        return
    if op in HOLD:
        if s=="test" and op=="blocked":t.pop("testRef",None)
        if s not in HOLD:t["previous"]=s
        t.update(stage=op,next=val(x,"note"))
        return
    need(s not in HOLD or (s=="decision" and op=="revise"),"请先核实恢复条件")
    need(not t.get("handoffs") or op=="revise","有未接手的任务，先核实原派工")
    need(not t.get("recoveryLimit") or op=="revise","接管次数已达上限，请转 decision")
    need(not t.get("checkStop") or (op=="verdict" and x.get("result")=="BLOCKED"),"先核实中断现场并逐项 checked")
    need(not waits(t) or op=="revise","仍有资源排队项，先核实处理")
    if op=="reassign":
        need(s in {"fix","test"},"仅在主修或验收人员不可用时换岗")
        old=assignment(t)
        if s=="test":
            dest=val(x,"tester")
            need(dest==QA,"独立验收由测试工程师完成")
            reset_check(t)
            t["tester"]=dest
        else:
            dest=engineer(x,t)
            reset_check(t)
            need(dest!=old,"同岗位换聊天请用 replacementReason")
            t["repair"].pop("fixRef",None)
            t["repair"]["owner"]=dest
        t.update(owner=dest,next=val(x,"note"))
    elif op=="revise":
        need(not t.get('repair') and not t.get('recoveryLimit') and not t.get('checkStop') and not t.get('handoffs') and s!='decision',
             '变更不能清空未结缺陷、待决策或中断记录')
        t.pop("slotWait",None)
        if t.get("accountWait"):
            t["scopeChange"]=val(x,"scopeChange")
            need(set(names(x,"criteria"))!=set(t["criteria"]),"验收未变，不重置返工")
        for k in ("repair","testRef","previous","accountWait","recoveryLimit","handoffs","lastStep"):t.pop(k,None)
        reset_check(t)
        t.update(stage="plan",version=t["version"]+1,criteria=names(x,"criteria"),candidate="",
                 evidence="",owner="研发总负责人",next=val(x,"note"))
    elif op=="plan":
        need(s=="queued","已受理")
        policy.plan(t,x)
        t.update(stage="plan",next=val(x,"note"))
    elif op=="build":
        need(s=="plan","请先定义方案及验收条件")
        need('copyFrom' not in x or 'fromItem' in x,'复制来源须关联原测试事项')
        if 'fromItem' in x:
            prior=casebook.selected(db,t,x)
            need(all(x.get('cases',{}).get(k)==v for k,v in prior['cases'].items()),'原定义已变化，重新确认本次范围')
            t['caseSource']=prior['source']
        policy.plan(t,x)
        if 'high' in (x.get('risk'),x.get('exposure')):t.setdefault('strategy',{})['exposure']='high'
        if t.get('independentRequired'):need(x.get('verification','independent')=='independent','本单已明确独立核验')
        if t.get('strategy',{}).get('exposure')=='high':
            need(x.get('verification','independent')=='independent','高风险保留独立验收')
        delivery.plan_check(t,x)
        devcheck.configure(t,x)
        t.update(stage="build",next=val(x,"note"))
    elif op=="independent":
        need(t.get("verification") and s in ("build","fix","test"),"原岗实测才需切换")
        if s=="fix" and t.get("verification",{}).get("kind")=="design":
            t["repair"]["tester"]=QA
        if s=="fix" and t["repair"]["owner"]==QA:
            t["repair"]["owner"]=engineer(x,{})
            t["repair"].pop("fixRef",None)
            t["owner"]=t["repair"]["owner"]
        devcheck.transfer_self(t)
        reset_check(t)
        t.pop('caseReport',None)
        if s=="test":
            t.update(owner=QA,tester=QA)
            if t.get('cases') and t.get('build',{}).get('validation')=='runtime':
                t['build']['caseDesign']=True
        elif s=="build":t["owner"]="研发总负责人"
        t["next"]=val(x,"note")
    elif op=="candidate":
        need(s in ("build","fix"),"当前不能提交候选版本")
        if s=="fix" and t.get("repair"):
            need(t["repair"].get("fixRef"),"缺少对应工程师的修复派工回执")
        work_receipt.prepare(t,x)
        devcheck.candidate(t,x)
        c=val(x,"candidate")
        need(c not in t.get("history",[]),"使用新的唯一构建标识")
        t.setdefault("history",[]).append(c)
        t.pop('assessment',None)
        policy.reasons(t,x)
        v=t.get("verification")
        tester=v["role"] if v else QA
        need(x.get("tester",tester)==tester,"验收人不符，核实本轮验收方式")
        t.pop("testRef",None)
        t.update(stage="test",candidate=c,next=("负责人复核设计文档" if v["kind"]=="design" else "负责人核验实测") if v else "独立验收",
                 owner="研发总负责人" if v else tester,tester=tester,evidence="")
    elif op=="verdict":
        need(s=="test" and val(x,"candidate")==t["candidate"],"非当前待验收版本")
        result=val(x,"result")
        need(result in ("PASS","FAIL","BLOCKED"),"无效结论")
        t["evidence"]=val(x,"evidence",500)
        if result!="BLOCKED":
            need(t.get("testRef"),"需要当前候选版本的交付或实测回执")
        if "tester" in x:need(val(x,"tester")==assignment(t),"验收人与本轮派工不符")
        if result=='PASS':
            if not t.get('verification') and casebook.required(t):need(casebook.valid(t) and t.get('caseReport',{}).get('file'),'缺少测试设计或结果文档')
            need(not t.get('cases') or {c['ac'] for c in t['cases'].values()}==set(t['criteria']),'有验收项缺用例')
            need(not work_receipt.gaps(t),'必验场景缺证或验证方式不符 '+dump(work_receipt.gaps(t)))
        policy.assess(t,x)
        if result=="PASS":
            need(set(names(x,"passed"))==set(t["criteria"]),"用例不全或未匹配")
            need(not x.get("failed") and not x.get("blocked"),"仍有失败或阻塞")
            if t.get("verification"):
                need(x.get("independent") is False and x.get("reviewed") is True,"原岗实测需负责人核验，不能标作独立测试")
            else:
                need(x.get("independent") is True,"需要独立实测证据")
            for defect in t.get('defects',{}).values():
                if defect['criterion'] in t['criteria']:defect['state']='passed'
            t.pop("repair",None)
            t.update(stage="done",owner="研发总负责人",next="已验收")
        elif result=="BLOCKED":
            if (t.get('mode')=='report' and casebook.required(t) and t.get('testRef')
                    and set(t.get('caseReport',{}).get('results',{}))==set(t['cases'])
                    and 'BLOCKED' in work_receipt.gaps(t).values()):
                return casebook.blocked_report(t)
            if t.get("verification"):
                reset_check(t)
                t.update(owner=QA,tester=QA)
            t.pop("testRef",None)
            t.update(stage="blocked",previous="test",next=val(x,"note"))
        else:
            need(set(names(x,"failed"))<=set(t["criteria"]),"未定义的失败项")
            if t.get('verification',{}).get('kind')=='design':
                x=dict(x)
                x.setdefault("owner","架构师")
            elif t.get("mode")=="report":
                t.update(stage="done",owner="研发总负责人",next="仅报告完成，产品未通过",reportedFailures=names(x,"failed"))
                return
            failed=names(x,"failed")
            t["repair"]=dict(tester=assignment(t),failed=failed,baseline=t["candidate"],defects=approval.track(t,x,failed))
            if t.get("verification",{}).get("kind")=="runtime-edit" and x.get("cause"):
                x=dict(x)
                x.setdefault("owner",QA)
            if t["rounds"]>=3:
                t.update(stage="decision",previous="escalate",owner="研发总负责人",next="三轮返工已用完，待用户决策")
            elif not x.get("owner") or not x.get("cause"):
                t.update(stage="diagnose",owner="架构师",next="只读定位，确定根因和主修角色")
            else:
                route_failure(t,x)
    elif op=="route":
        need(s=="diagnose" and t["repair"].get("diagnoseRef"),"先核实定位回执")
        route_failure(t,x)
    elif op=="ruling":
        need(s=="escalate" and (t["rounds"]<3 or t.get("extraRepair")),"裁决不能绕过返工上限")
        need(x.get("reviewed") is True and t.get("testRef") and t.get("evidence"),
             "负责人须核对本轮失败回执与证据，再记录裁决依据")
        t["repair"]["owner"]=engineer(x,t)
        if t.get("verification") and t["verification"]["role"]!=t["repair"]["owner"]:
            t.pop("verification")
        need(not any(a['plan']==val(x,'note') and set(a['failed'])==set(t['repair']['failed']) for a in t.get('rulings',[])),
             '同一失败项需调整处理方案')
        t.setdefault('rulings',[]).append(dict(plan=val(x,'note'),failed=t['repair']['failed']))
        approval.retry(t)
        t.pop('extraRepair',None)
        t["repair"]["ruling"]=dict(note=val(x,"note"),testRef=t["testRef"])
        t.update(stage="fix",rounds=t["rounds"]+1,owner=t["repair"]["owner"],next=val(x,"note"))
    else:
        raise ValueError("不支持的操作")

def rows(db):
    return sorted((json.loads(r[0]) for r in db.execute("SELECT data FROM tickets")),
                  key=lambda t:(t["priority"],t["created"],t["item"]))

def register_route(t,x,data):
    chat=str(UUID(val(x,"coordinatorChat")))
    need(not any(o.get("coordinatorChat")==chat or chat in o.get("usedChats",[]) for o in data),
         "协调聊天已用于其他需求或专业派工")
    t["coordinatorChat"]=chat
    if "parentChat" in x or "requestRef" in x:
        parent=str(UUID(val(x,"parentChat")))
        ref=val(x,"requestRef")
        need(parent!=chat and not any(parent in o.get("usedChats",[]) for o in data),"无效入口聊天")
        need(not any(o.get("requestRef")==ref for o in data),"原消息已有归属，不可重复受理")
        t.update(parentChat=parent,requestRef=ref)
    if "intakeId" in x:
        k=val(x,"intakeId")
        need(not any(o.get("intakeId")==k for o in data),"受理号已经关联其他事项")
        t["intakeId"]=k

def mutate(db,x,actor=None,observed_ref=None):
    need(isinstance(x,dict),"只接受单个事件对象")
    need(all(isinstance(k,str) and k.casefold() not in {"username","password","passwd","secret","authorization","cookie","token","apikey","credential","credentials","storagestate"} for k in x),
         "事件禁止携带登录资料")
    token=val(x,"event")
    op=val(x,"op")
    item=x.get("item")
    need(type(item)==int and item>0,"item 必须是本机正整数事项编号")
    old=db.execute("SELECT data FROM events WHERE token=?",(token,)).fetchone()
    if old:
        previous=json.loads(old[0])
        if op=="escalation" and previous.get("op")==op:
            previous["rev"]=x.get("rev")
        need(previous==x,"事件号已被另一条操作使用")
        return {"duplicate":True,"item":item}
    data=rows(db)
    t=next((r for r in data if r["item"]==item),None)
    ts=now()
    changes_queue=op not in {"checkpoint","sync","attach","note","observe"}
    before=available(db,data) if changes_queue else []
    if op=="new":
        need(not t,"已登记，禁止重复建单")
        t=fresh(x,ts)
        policy.begin(t,x)
        if set(x)&{"coordinatorChat","requestRef","parentChat","intakeId"}:register_route(t,x,data)
        projects.assign(db,t,x,data)
        if maintenance.active(t):need(t.get("projectId") and t.get("coordinatorChat"),"维护需绑定项目和负责人")
        evolution.link(db,t,x)
        if t.get("projectId") or "size" in x:t["review"]=approval.policy(x)
        if x.get('smallBatch'):
            need(x['smallBatch'] is True and t.get('projectId') and t.get('coordinatorChat') and t['mode']=='delivery','小项需绑定项目、负责人及交付范围')
            t['smallBatch']=True
    else:
        need(t and t["rev"]==x.get("rev") and t["version"]==x.get("version"),"事项不存在或已变更，先重读 show，再判断回执归属")
    if op in ops_guard.OPS:
        need(t.get('coordinatorChat') and actor==t['coordinatorChat'],'只有本单负责人能处理更新')
    if "deliverySummary" in x:evolution.extra(x)
    if op=="reserve":
        need('receipt' not in x,'测试结果由原岗在实测后登记')
        need(x.get("role") not in {"独立评审员","技术裁决专家"},"评审和裁决由本单负责人完成")
    if op=='commit':
        j=t['jobs'].get(x.get('job'))
        need(j and j['role'] in ENGINEERS and j.get('ref') and j['ref']==x.get('ref')
             and actor and actor==j.get('chat') and actor!=t.get('coordinatorChat') and not j.get('parentRef')
             and t.get('chats',{}).get(j['role'])==actor,'仅限在途原开发岗按本次 ref 分批提交')
    elif op in ('test-plan','test-results'):
        need(t.get('coordinatorChat') and actor!=t['coordinatorChat'],'请由原测试岗提交用例')
    elif t.get("coordinatorChat") and op!="checkpoint" and not (op=="observe" and observed_ref and observed_ref==x.get("ref")):
        need(actor==t["coordinatorChat"],"非本事项负责人聊天，禁止跨单写入")
    maintenance.guard(t,x)
    approval.guard(t,x)
    ops_guard.guard(t,x)
    if op=="answer":
        need(x.get('replyRef') not in {t.get('requestRef'),*(j.get('ref') for j in t['jobs'].values())},'派工或受理消息不能用作审批回复')
        need(not db.execute("SELECT 1 FROM config WHERE name LIKE 'follow:%' AND json_extract(data,'$.sentRef')=? LIMIT 1",(x.get('replyRef'),)).fetchone(),'续办派工仅说明任务范围，不能代替本人审批')
        need(not db.execute("SELECT 1 FROM events WHERE json_extract(data,'$.op')='answer' AND json_extract(data,'$.replyRef')=? LIMIT 1",(val(x,'replyRef',240),)).fetchone(),'同一审批答复不能跨单复用')
        rec=schedule.native(db,item)
        need(not rec or (rec.get('status') not in CLOSED and rec.get('title')==t['title'] and rec.get('chat')==t.get('coordinatorChat')),'原生卡已关闭或归属变化')
    if t.get('workspaceWait'):
        need(op not in ('build','reserve','candidate','commit','integrate','adopt'),'主工作区排队中，收到就绪回执后先重试 workspace')
    if op in {"graph","ops-review","ops-take","review","change","repair-review","append","reserve","candidate","build","workspace","commit","integrate","observe","adopt","reconcile-branch","ruling","independent"} or (op=="verdict" and x.get("result")=="PASS"):
        rec=schedule.native(db,item)
        resubmit=(op=='repair-review' and rec.get('status')=='needs-you' and rec.get('chat')==t.get('coordinatorChat') and rec.get('title')==t['title'])
        need(resubmit or schedule.allowed(db,t),"原生卡已暂停、变更、取消或改派，核实后再操作")
    if t.get('verification',{}).get('kind')=='design':
        need(op not in ('commit','integrate','adopt','observe','workspace','reconcile-branch'),'设计复核不运行、提交或切换工作区')
        if op=='verdict' and x.get('result')=='FAIL':
            need(x.get('reviewed') is True and x.get('independent') is False and val(x,'cause'),
                 '请负责人写明本次设计差异')
    if op in {"candidate","integrate","commit","build"}:
        need(not schedule.prerequisites(t,data),"前置事项未完成或版本变化")
    if t.get("projectId") and op in ("reserve","candidate","build","commit","integrate"):
        p=projects.bound(db,t)
        if op!="build" or t.get('smallBatch'):need(t.get("workspace"),"请先执行 workspace 绑定本单工作区")
        v=projects.guides(p['root'])
        need(v==t['skillVersion'],"团队或项目指南已变化，无在途且核实后用 act guides，传 reviewed=true 和 note")
    if op=="cleanup":
        record=schedule.native(db,item)
        if record:need(record.get("chat")==t.get("coordinatorChat") and record.get("title")==t["title"] and
                       record.get("status") in (t["stage"],"in-progress","waiting","planned"),"原生卡归属、标题或状态变化，保留待核实")
    if op=="sync":
        actual=db.execute("SELECT data,version FROM native WHERE id=?",(item,)).fetchone()
        need(actual and actual[1]==x.get("nativeVersion"),"请刷新原生事项并提交核实过的 nativeVersion")
        record=json.loads(actual[0])
        need(not t.get("coordinatorChat") or t["coordinatorChat"]==record.get("chat"),"原生卡所属会话不符")
        t["nativeVersion"]=actual[1]
        if record["status"]=="in-progress":
            t["startedNative"]=True
            t.pop("waitingGrant",None)
        if record["status"]=="planned":t.pop("startedNative",None)
        need(record["status"]==card(t)["status"] and record["title"]==t["title"],"本地与原生事项状态或标题不一致")
    if op=="attach":
        ref=val(x,"ref")
        need(not db.execute("SELECT 1 FROM events WHERE json_extract(data,'$.op')='attach' AND json_extract(data,'$.ref')=? LIMIT 1",(ref,)).fetchone(),
             "此消息已登记，核实历史回执，不得再次认领")
    signal=None
    tracked=(t.get('checkStop',{}) if op=='checked' else t['jobs']).get(x.get('job')) if op in ('checked','release') else None
    observed=None
    if op in ('release','checkpoint') and projects.home(db).resolve()==(Path.home()/'.orca-rd').resolve():
        observed=t.get('jobs',{}).get(x.get('job'))
        if observed and observed.get('ref') and observed['ref']==x.get('ref'):
            signal=efficiency.observe(observed)
            if op=='checkpoint' and not signal:
                signal=efficiency.progress_hint(observed)
    if op=='test-results':
        need(schedule.allowed(db,t),'原卡已暂停，先核实')
        casebook.submit_results(t,x,actor)
    elif op=='test-plan':
        casebook.submit(db,t,x,actor)
    elif op=='reconcile-report':
        casebook.reconcile(db,t,x,ts)
    elif op=="reconcile-history":
        maintenance.reconcile(db,t,x,data,ts)
    elif op=="checkpoint":
        recovery.progress(t,x,ts)
    elif op=="guides":
        need(not t["jobs"] and t.get("projectId") and x.get("reviewed") is True,"先核实本次技能和项目约束变化")
        t["skillVersion"]=projects.guides(projects.bound(db,t)["root"])
        t["next"]=val(x,"note")
    elif op in ("workspace","commit","integrate","observe","cleanup","adopt","reconcile-branch"):
        need(t.get("projectId") and t.get("run"),"缺少项目绑定或 Run")
        delivery.handle(db,t,x,data)
        if op=='reconcile-branch':
            t.pop('assessment',None)
            t.setdefault('jointReasons',[]).append('分支冲突解决后回归')
    else:
        if t.get("projectId") and op=="verdict" and x.get("result")=="PASS":
            need(t.get("build",{}).get("head")==t["workspace"]["head"],"候选版本变化")
            delivery.check_design(t,delivery.verify(db,t,True))
            if t["build"]["validation"]=="runtime":
                need(t.get("runtimeProof",{}).get("ref")==t.get("testRef") and t.get("testRef"),"缺少当前实际版本验收证据")
        if op in ("resume","reopen") and schedule.native(db,item).get("status") in ("canceled","done","needs-you"):
            need(False,"请按用户决定先核对并恢复原生卡状态")
        if op=="reopen" and t.get("projectId"):
            w=t.get("temporary") or t.get('workspace',{})
            need(w.get("kind")!="temporary" or w.get("removed"),"先核实上轮待回收的工作树")
        if op=="revise" and t.get("projectId"):
            t.setdefault("changes",[]).append(dict(version=t["version"],prior=t["criteria"],impact=val(x,"impact",500),
                                                    candidate=t["candidate"],testRef=t.get("testRef")))
        apply(t,x,data,db)
        if op=='release' and x.get('completed') and maintenance.active(t):
            maintenance.complete(db,t,x,ts)
        if op=="revise":policy.reset(t,x)
        if t.get("projectId"):
            if op=="candidate":
                delivery.candidate(db,t,x)
                t.pop('casePlan',None)
                if (not t.get('verification') and t['build']['validation']=='runtime'
                        and (t.get('cases') or t.get('intakeId'))):
                    need(t.get('cases') and {c['ac'] for c in t['cases'].values()}==set(t['criteria']),'独立运行验收须逐项提供 cases')
                    t['build']['caseDesign']=True
            if op=="verdict" and x.get("result")=="PASS" and t["workspace"]["kind"]=="temporary" and t["workspace"]["head"]!=t["workspace"]["base"]:
                t.update(stage="integrate",next="进入个人分支集成队列，集成后独立回归")
            if op in ("verdict","cancel") and t["stage"] in CLOSED:evolution.record(db,t,x,ts)
            if op=="verdict" and x.get("result")=="PASS":advance_batch(t)
            if op=="reopen" and t.get('projectId') and 'environment' in x:
                import environments
                p=projects.registry(db,t['projectId'])
                p.update(environment=x['environment'],runtime=environments.select(db,t['projectId'],x['environment']))
                t.update(environment=x['environment'],policyHash=projects.fingerprint(p))
            if op=="reopen" and t.get("workspace"):
                t.pop("workspace",None)
                t.pop("temporary",None)
                t.pop("integrationOwner",None)
    task_graph.record(t,x,tracked)
    need(t["priority"] in ("P0","P1","P2","P3"),"优先级要求 P0 至 P3")
    if op=='candidate' and not t.get('verification'):t.pop('caseReport',None)
    if op not in {"sync","checkpoint","observe"}:
        t["rev"]+=1
        t["updated"]=ts
    db.execute("INSERT OR REPLACE INTO tickets VALUES(?,?)",(item,dump(t)))
    db.execute("INSERT INTO events VALUES(?,?,?,?)",(token,item,ts,dump(x)))
    result={"item":item,"version":t["version"],"rev":t["rev"],"board":card(t),"pending":t["rev"]!=t["synced"]}
    if op=="release" and x.get("services"):result["services"]=work_receipt.services(t)
    if op=="reserve":
        job=t["jobs"].get(x["job"].strip())
        if not job:result["queued"]=True
        else:
            result["brief"]=policy.brief(t,job)
            if job["role"]!=QA:
                saved=evolution.carry(db,t)
                if saved:result["brief"]["priorDelivery"]=saved
            if job.get("account"):result["account"]=job["account"]
            if "target" in job:
                result["route"]=dict(kind="bot",to="bot:"+job["role"],chat=job["target"],type="question")
            elif job.get("parentRef"):
                result["route"]=dict(kind="worker",parentRef=job["parentRef"])
    if signal and op!='release':result['executionSignal']=signal
    if op=='release' and observed and observed.get('shellHealth',{}).get('level')=='lead':
        result['reviewSignal']=dict(observed['shellHealth'],role=observed['role'],advice=efficiency.advice(observed['shellHealth']))
    if op=='release' and observed and observed.get('costHint'):
        result.setdefault('reviewSignal',observed['costHint'])
    if op=='answer' and t.get('projectId') and t['stage'] not in CLOSED and not t.get('approval'):
        current=projects.guides(projects.registry(db,t['projectId'])['root'])
        if current!=t.get('skillVersion'):
            result['guideNotice']='指南已变化。先核对本次变更，再按 guides 记录，不重复发起已完成的审批。'
    if op in ('new','plan','bind','build'):result['strategy']=t.get('strategy',{})
    if op in ('plan','build') and 'comparison' in t:result['comparison']=t['comparison']
    if op in ('plan','build','candidate','append','integrate','verdict','change','answer') and policy.joint(t):
        result['joint']=policy.joint(t)
    if changes_queue:
        ready=available(db,rows(db))
        result["ready"]=list(dict.fromkeys(a["item"] for a in ready))
        result["wake"]=schedule.notifications(db,before,ready,item)
    if t.get("workspace"):result["workspace"]=t["workspace"]
    if t.get("stage")=="integrate":result["nextAction"]="integrate"
    if op=="workspace" and t.get("workspaceWait"):result.update(queued=True,workspaceWait=t["workspaceWait"])
    if op=="append":result["placement"]="next" if t.get("nextBatch") else "current"
    if t.get('smallBatch') and op in ('new','append','verdict','revise'):
        result['batch']=dict(criteria=t['criteria'],nextBatch=t.get('nextBatch',[]),passed=len(t.get('batches',[])))
        if op=='verdict' and t['stage']=='plan':result['nextAction']='plan'
    if t.get("projectId") and op=="reserve" and not result.get("queued"):
        result["dataScope"]=t["dataScope"]
        if job.get('testData'):result['testData']=job['testData']
        result["environment"]=t["environment"]
    if op=='ops-take':
        result['permit']=dict(request=t['opsRunning']['request'],target=t['opsRunning']['target'],singleUse=True)
    if t.get('approval') and op in ('review','change','repair-review','ops-review','answer'):
        result['approval']=dict(t['approval'])
        if op=='answer':result['approval']['summary']='已暂缓，原请求保留。'+result['approval']['summary']
    if op=='change' and t.get('changeDraft'):result['deferred']=True
    if op in ('change','answer') and t['version']!=x.get('version'):
        result['scopeUpdate']=dict(criteria=t['criteria'],affected=t['changes'][-1]['affected'],impact=t['changes'][-1]['impact'])
    if t.get("dependsOn"):result["waitingFor"]=schedule.prerequisites(t,data)
    result.update(next_step(t))
    if op!="checkpoint":result.update(task_graph.preview(t))
    return result

def native_view(db, data):
    mirrored={n:json.loads(v) for n,v in db.execute("SELECT id,data FROM native")}
    for t in data:
        record=mirrored.pop(t["item"],None)
        if record and (record["status"]!=card(t)["status"] or record["title"]!=t["title"]):
            t["synced"]=0
    display=[]
    for r in mirrored.values():
        status=r["status"]
        stage={"planned":"queued","in-progress":"build","needs-you":"decision","waiting":"blocked",
               "done":"done","canceled":"canceled"}.get(status,"decision")
        display.append(dict(item=r["item"],title=r["title"],project="原生事项",stage=stage,priority="",
          status=status,summary="仅原生记录 · "+status,next="未关联研发验收记录",candidate="",resources=[],
          updated=r["updated"],pending=False))
    return display

def import_native(db,x):
    need(isinstance(x,dict) and isinstance(x.get("items"),list),"请传原生事项列表")
    owner=val(x,"botId")
    old=db.execute("SELECT data FROM config WHERE name='bot'").fetchone()
    need(not old or old[0]==owner,"负责人不匹配，请核实本机团队")
    db.execute("INSERT OR IGNORE INTO config VALUES('bot',?)",(owner,))
    for r in x["items"]:
        n=r["number"]
        need(type(n)==int and n>0 and r["owner"]["botId"]==owner,"事项归属不匹配")
        value=dict(item=n,title=val(r,"title",500),status=val(r,"status").replace("_","-"),chat=(r.get("chat") or {}).get("id"),
                   updated=dt.datetime.fromtimestamp(r["updatedAt"]/1000,dt.timezone.utc).isoformat())
        db.execute("INSERT INTO native VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,version=excluded.version WHERE excluded.version>=native.version",(n,dump(value),int(r["version"])))
    return {"read":len(x["items"])}

def render(data,path,other=()):
    template=(ROOT/"assets"/"board.html").read_text(encoding="utf-8")
    public=[dict(card(t),stage=t["stage"],priority=t["priority"],project=t["project"],
                 updated=t["updated"],candidate=t["candidate"],resources=[a for j in t["jobs"].values() for a in j["resources"]],
                 pending=t["rev"]!=t["synced"]) for t in data]
    payload=dump(public+list(other)).replace("<",r"\u003c").replace(">",r"\u003e").replace("&",r"\u0026")
    content=template.replace("__SNAPSHOT__",payload)
    path.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.NamedTemporaryFile("w",dir=path.parent,encoding="utf-8",delete=False) as f:
        f.write(content)
    try:os.replace(f.name,path)
    finally:Path(f.name).unlink(missing_ok=True)

def close_tree(db,t):
    """Run only after the owning chat has reconciled a closed native card."""
    from uuid import uuid4
    n=t['item']
    native=schedule.native(db,n)
    need(delivery.pending_tree(t) and t.get('synced')==t['rev'] and native.get('status')==t['stage'] and
         native.get('chat')==t.get('coordinatorChat') and native.get('title')==t['title'] and
         t.get('nativeVersion')==native.get('nativeVersion'),'需核对原生结单记录，暂不回收')
    delivery.handle(db,t,dict(op='cleanup',confirmed=True),rows(db))
    evt=dict(op='auto-cleanup',item=n,version=t['version'],rev=t['rev'],event=uuid4().hex)
    db.execute('UPDATE tickets SET data=? WHERE id=?',(dump(t),n))
    db.execute('INSERT INTO events VALUES(?,?,?,?)',(evt['event'],n,now(),dump(evt)))
    return True

def dispatch_context(db,ref):
    # Resolve the exact dispatch without materializing other chats or acquiring a writer lock.
    hits=[(json.loads(t),json.loads(j)) for t,j in db.execute(
        """SELECT t.data,j.value FROM tickets AS t, json_each(t.data,'$.jobs') AS j
           WHERE json_extract(j.value,'$.ref')=? LIMIT 2""",(ref,))]
    need(len(hits)==1,"未找到唯一有效派工。若刚收件，负责人可能尚未 attach。先读已授权材料，再按原消息 ID 核实一次。仍无效回报负责人，不猜引用或重发。")
    t,j=hits[0]
    need(schedule.allowed(db,t) and t["stage"] not in CLOSED|HOLD,"任务暂停或已结束")
    if t.get('projectId'):delivery.verify(db,t)
    out={k:t[k] for k in ("item","version","run","projectId","project","workspace","environment","dataScope","candidate","skillVersion","verification","criteria") if k in t}
    if t.get("projectId"):
        runtime=projects.bound(db,t)["runtime"]
        out["runtime"]={k:runtime[k] for k in ("entry","services","nginx","localAI","fallback","mode","upstream","note") if k in runtime}
        if runtime.get("systems"):out["runtime"]["systems"]=list(runtime["systems"])
        upstream=projects.config(db,'environments').get('upstreams',{}).get(t['environment'])
        if upstream:out['runtime']['upstream']=upstream
    out.update(role=j["role"],resources=j["resources"])
    if j.get('testData'):out['testData']=j['testData']
    if j.get("chat"):out["chat"]=j["chat"]
    policy.compact(t,j,out)
    if t['stage']=='test' and j['role']==QA and casebook.required(t):
        if t.get('caseSource'):out['caseSource']=t['caseSource']
        if t.get('mode')=='report':
            out['resultCommand']='observe after 和退出清理后，按 ref 用 rd.py test-results 提交 results、账号状态和可选 fixture。再向负责人回复，勿自行结单。'
        out['casePlan']=t.get('casePlan') or dict(required=True,command='rd.py test-plan <原消息ID>，见 quality-gate 的用例登记示例，先于 observe before')
    if j.get('jointCheck') or (t['stage']=='test' and t.get('build',{}).get('validation')!='source' and j['role']==QA):
        out['observe']='实际操作前后各用 rd.py observe <原消息ID>，标准输入 JSON {point:before或after,runtime:{pid:实测服务进程号,deployment:实测版本依据}}。运行工作区 runtime 对象还需实际对象 runtimeDigest，与候选核对。'
        if not j.get('jointCheck') and t.get('build',{}).get('runtimeDigest'):out['runtimeDigest']=t['build']['runtimeDigest']
    baseline=evolution.carry(db,t)
    if baseline and j["role"]!=QA:out['priorDelivery']=baseline
    return out

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("action",choices=["act","next","commit","test-plan","test-results","strategy","compare","efficiency","deliveries","related","environment","apply","routes","list","context","stats","show","history","board","pending","import-native","accounts","account-clear","observe","checkpoint","handover","patrol"])
    parser.add_argument("--orca")
    parser.add_argument("--precheck",action="store_true")
    parser.add_argument("arg",nargs="?")
    parser.add_argument("--sandbox",type=Path,help="Only for tests. Use a fresh temporary directory.")
    opt=parser.parse_args()
    if opt.action in ('next','act'):
        import actions
        try:
            req=json.loads(sys.stdin.read().lstrip('\ufeff')) if opt.action=='act' else {}
            print(dump(actions.run(opt,req,execute)))
        except (ValueError,TypeError,KeyError,sqlite3.Error,OSError,delivery.subprocess.SubprocessError) as exc:
            hint='停止本动作，反馈原错误。条件真正变化后传 correction。' if '连续两次' in str(exc) else '仅按提示修正一次，投递或写入结果未知时核实原回执，不重发。'
            print(dump(dict(error=str(exc)[:300],next=hint)))
            sys.exit(2)
        return
    out=execute(opt)
    if out is not None:print(dump(out))

def execute(opt):
    if opt.action in ("strategy","compare"):
        req=json.loads(sys.stdin.read().lstrip("\ufeff"))
        print(dump(policy.preview(req) if opt.action=="strategy" else policy.compare(req)))
        return
    home=opt.sandbox or Path.home()/".orca-rd"
    home.mkdir(parents=True,exist_ok=True)
    if opt.action=="context":
        with contextlib.closing(sqlite3.connect((home/"state.sqlite").as_uri()+"?mode=ro",uri=True)) as db:
            db.execute("BEGIN")
            print(dump(dispatch_context(db,val({"ref":opt.arg},"ref"))))
        return
    if opt.action in ("deliveries","related","environment","efficiency"):
        import environments
        with contextlib.closing(sqlite3.connect((home/"state.sqlite").as_uri()+"?mode=ro",uri=True)) as db:
            if opt.action=='efficiency':
                need(not opt.sandbox,'真实用量诊断不读模拟会话')
                t=projects.tickets(db).get(int(opt.arg))
                need(t,'找不到该事项')
                out=efficiency.report(db,t)
            elif opt.action=="deliveries":out=evolution.versions(db,int(opt.arg))
            elif opt.action=="related":
                query=json.loads(sys.stdin.read().lstrip("\ufeff"))
                out=evolution.candidates(db,projects.match(db,query["projectId"]),query)
            else:out=environments.lookup(db,json.loads(sys.stdin.read().lstrip("\ufeff")))
            print(dump(out))
        return
    board=home/"rd-board.html"
    if not opt.sandbox and (home/"board-path.txt").is_file():
        board=Path((home/"board-path.txt").read_text(encoding="utf-8-sig").strip())
        need(board.is_absolute() and board.name=="rd-board.html","看板目标无效")
    with contextlib.closing(sqlite3.connect(home/"state.sqlite",timeout=10)) as db:
        db.execute("CREATE TABLE IF NOT EXISTS tickets (id INTEGER PRIMARY KEY,data TEXT NOT NULL)")
        db.execute("CREATE TABLE IF NOT EXISTS events (token TEXT PRIMARY KEY,item INTEGER,ts TEXT,data TEXT)")
        db.execute("CREATE TABLE IF NOT EXISTS native (id INTEGER PRIMARY KEY,data TEXT,version INTEGER)")
        db.execute("CREATE TABLE IF NOT EXISTS config (name TEXT PRIMARY KEY,data TEXT)")
        actor=None
        tab=None
        live_card=None
        if opt.action in ("observe","commit","test-plan","test-results"):
            ref=val({"ref":opt.arg},"ref")
            event=json.loads(sys.stdin.read().lstrip("\ufeff"))
            if opt.action=='commit':
                need(not opt.sandbox and isinstance(event,dict) and set(event)=={'files','message'},'开发岗提交仅传 files 和 message')
            elif opt.action in ('test-plan','test-results'):
                need(not opt.sandbox and isinstance(event,dict),'测试用例须提交 JSON 对象')
                event={'plan' if opt.action=='test-plan' else 'receipt':event}
            else:need(set(event)=={"runtime","point"},"只接受本轮 runtime 和 point")
            hits=[(t,k) for t in rows(db) for k,j in t["jobs"].items() if j["ref"]==ref]
            need(len(hits)==1,"请核实本次派工已绑定且仍在执行")
            ticket,job=hits[0]
            if not opt.sandbox:
                import coord
                if opt.action in ('commit','test-plan','test-results'):
                    j=ticket['jobs'][job]
                    roles=ENGINEERS if opt.action=='commit' else {QA}
                    need(j['role'] in roles and j.get('chat'),'仅对应的在途岗位可提交')
                    active=coord.cli(opt.orca,'bot','chats','--bot',j['role'])
                    mine=[row for row in active['chats'] if row.get('self') and not row.get('home') and not row.get('closed')]
                    need(active.get('bot')==j['role'] and len(mine)==1 and mine[0]['id']==j['chat'],'提交人须为本次派工的原岗位子会话')
                    actor=mine[0]['id']
                live_card=coord.manager_item(opt.orca,ticket)
        reclaimed=[]
        if opt.action=="apply":
            raw=opt.arg if opt.arg and opt.arg!="-" else sys.stdin.read()
            ev=json.loads(raw.lstrip("\ufeff"))
            need(not isinstance(ev,dict) or ev.get("op") not in ("commit","test-plan","test-results"),"请由原岗位使用 rd.py commit 或 test-plan <ref>")
            if isinstance(ev,dict) and ev.get("op")!="checkpoint" and (ev.get("coordinatorChat") or
                db.execute("SELECT 1 FROM tickets WHERE id=? AND json_extract(data,'$.coordinatorChat') IS NOT NULL",(ev.get("item"),)).fetchone()):
                need(not opt.sandbox,"路由模拟使用离线测试，不访问 Orca")
                import coord
                me=coord.identity(opt.orca)[0]
                actor=me["id"]
                if ev["op"] in ("reserve","attach"):
                    need(not me.get("home"),"主派工仅由本单协调子会话直达岗位子会话，Home 不派工")
                if ev["op"] in ("reserve","attach") and not db.execute("SELECT 1 FROM events WHERE token=?",(ev.get("event"),)).fetchone():
                    current=projects.tickets(db)[ev["item"]]
                    need(current["coordinatorChat"]==actor,"非本单协调会话")
                    tab=coord.preflight(opt.orca,current,ev)
                if ev["op"] in ("reconcile-report","reconcile-history","new","graph","ops-review","ops-take","ops-result","ops-drop","review","change","repair-review","answer","append","reserve","candidate","workspace","commit","integrate","observe","build","verdict","sync","cleanup","adopt","resume","reopen","reconcile-branch","ruling","independent"):
                    live_card=coord.cli(opt.orca,"bot","item","show",ev["item"])["item"]
                    need(live_card["chat"]["id"]==actor and live_card["number"]==ev["item"],"原生卡已切换归属")
                    if ev["op"]=="new" and projects.config(db).get("projects"):
                        need(ev.get("projectId") or ev.get("nonProject") is True,"新项目须经 coord.py init 受理")
                if ev["op"]=="reserve" and tab is None and live_card and actor==live_card["chat"]["id"]:
                    import turn_cleanup
                    reclaimed=turn_cleanup.inspect(home,opt.orca,apply=True,pressure=True)
        db.execute("BEGIN IMMEDIATE")
        if live_card:
            import_native(db,dict(botId=live_card["owner"]["botId"],items=[live_card]))
            db.commit()
            db.execute("BEGIN IMMEDIATE")
        if opt.action=="import-native":
            out=import_native(db,json.load(sys.stdin))
        elif opt.action in ("accounts","account-clear"):
            if opt.action=="account-clear":
                req=json.load(sys.stdin)
                need(isinstance(req,dict) and req.get("confirmedOffline") is True,"请先核实专用测试账号确已离线")
                before=available(db,rows(db))
                account_pool.clear(db,val(req,"account"),val(req,"event"))
            out=account_pool.status(db,rows(db))
            if opt.action=="account-clear":
                ready=available(db,rows(db))
                out["ready"]=list(dict.fromkeys(a["item"] for a in ready))
                out["wake"]=schedule.notifications(db,before,ready)
        elif opt.action in ("observe","commit","test-plan","test-results"):
            from uuid import uuid4
            t=projects.tickets(db)[ticket['item']]
            need(t.get("coordinatorChat") and t["version"]==ticket["version"],"重新核实派工")
            e=dict(event,op=opt.action,item=t["item"],event=uuid4().hex,job=job,ref=ref,version=t["version"],rev=t["rev"])
            if opt.action=='test-results':
                out=mutate(db,e,actor=actor)
                out=dict(item=t['item'],rev=out['rev'],registered=True)
            elif opt.action=='test-plan':
                out=mutate(db,e,actor=actor)
                recorded=projects.tickets(db)[t['item']]
                out=dict(item=t['item'],rev=out['rev'],file=recorded['casePlan']['file'],cases=list(recorded['cases']))
            elif opt.action=='commit':
                need(t['coordinatorChat']==ticket['coordinatorChat'],'负责人已变更，请重新核实')
                out=mutate(db,e,actor=actor)
                out=dict(item=t['item'],job=job,head=out['workspace']['head'],rev=out['rev'])
            else:
                out=mutate(db,e,observed_ref=ref)
                out=dict(item=t['item'],job=job,point=e['point'],rev=out['rev'],recorded=True)
        elif opt.action=="stats":
            out=[]
            for t in rows(db):
                if opt.arg and int(opt.arg)!=t['item']:continue
                out.append(dict(item=t["item"],projectId=t.get("projectId"),stage=t["stage"],attempts=t.get("attemptCount",0),
                        rounds=t["rounds"],waiting=list(waits(t)),waitingFor=schedule.prerequisites(t,rows(db)),
                        elapsedSeconds=int((dt.datetime.fromisoformat(t["updated"] if t["stage"] in CLOSED else now())-dt.datetime.fromisoformat(t["created"])).total_seconds())))
        elif opt.action=="checkpoint":
            ref=val({"ref":opt.arg},"ref")
            matches=[(t,k) for t in rows(db) for k,j in t["jobs"].items() if j["ref"]==ref]
            need(len(matches)==1,"仅允许当前在途派工更新自己的检查点")
            t,k=matches[0]
            fields=json.loads(sys.stdin.read().lstrip("\ufeff"))
            need(isinstance(fields,dict) and set(fields)<={"done","next","sideEffects","evidence"},"检查点字段不符")
            from uuid import uuid4
            event_result=mutate(db,dict(fields,op="checkpoint",item=t["item"],job=k,ref=ref,version=t["version"],rev=t["rev"],event=uuid4().hex))
            out={"saved":True,"item":t["item"],"job":k}
            if event_result.get('executionSignal'):out['executionSignal']=event_result['executionSignal']
        elif opt.action=="patrol":
            data=rows(db)
            ts=dt.datetime.now(dt.timezone.utc)
            if opt.precheck:
                alerts=recovery.due(db,data,ts,claim=True)
                if alerts:
                    db.execute("INSERT OR REPLACE INTO config VALUES('patrol-latest',?)",(dump(dict(at=ts.isoformat(),alerts=alerts)),))
                db.commit()
                if not alerts:sys.exit(1)
                out={"count":len(alerts)}
            else:
                latest=db.execute("SELECT data FROM config WHERE name='patrol-latest'").fetchone()
                out={"due":recovery.due(db,data,ts),"lastWake":json.loads(latest[0]) if latest else None}
        elif opt.action=="apply":
            current=projects.tickets(db).get(ev.get('item'))
            counter=action_errors.check(db,current,ev,actor)
            try:
                out=mutate(db,ev,actor=actor)
            except ValueError as err:
                db.rollback()
                if counter:
                    db.execute("BEGIN IMMEDIATE")
                    signal=action_errors.record(db,counter,current,err)
                    db.commit()
                    if signal:raise ValueError(signal+' '+str(err)) from err
                raise
            if reclaimed:out["turns"]=reclaimed
        elif opt.action=="routes":
            import coord
            out=coord.routes(db)
        elif opt.action=="history":
            out=[dict(time=a,event=json.loads(b)) for a,b in db.execute("SELECT ts,data FROM events WHERE item=? ORDER BY rowid",(int(opt.arg),))]
        elif opt.action in ("show","handover"):
            match=db.execute("SELECT data FROM tickets WHERE id=?",(int(opt.arg),)).fetchone()
            need(match,"事项未登记")
            out=json.loads(match[0])
            prior=evolution.carry(db,out)
            if opt.action=="handover":out=recovery.handover(out)
            if prior:out['priorDelivery']=prior
            out.update(next_step(out))
            if out.get('graph'):out['graphStatus']=task_graph.preview(out).get('graph')
            if policy.joint(out):out["joint"]=policy.joint(out)
        elif opt.action=="pending":
            data=rows(db)
            other=native_view(db,data)
            out={"pending":[card(t) for t in data if t["synced"]!=t["rev"]],"nativeOnly":[r["item"] for r in other]}
        elif opt.action=="list":
            out=rows(db)
        else:out={"board":str(board),"count":len(rows(db))}
        db.commit()
        if opt.action=="apply" and not out.get("duplicate") and not opt.sandbox:
            if ev["op"]=="sync" and out.get("nextAction")=="cleanup" and live_card:
                try:
                    db.execute("BEGIN IMMEDIATE")
                    current=projects.tickets(db)[ev['item']]
                    need(current["coordinatorChat"]==actor and current["rev"]==out["rev"],"待回收任务已变更")
                    close_tree(db,current)
                    db.commit()
                    out.pop("nextAction")
                    out.update(cleaned=True,workspace=current['workspace'])
                except (ValueError,OSError,KeyError,sqlite3.Error,delivery.subprocess.SubprocessError) as err:
                    db.rollback()
                    out["cleanupNotice"]="已结单，回收需核实。"+str(err)[:200]
            if live_card and (out.get('approval') or ev['op']=='answer' or out.get('scopeUpdate')):
                try:
                    if out.get('approval'):
                        approval.ask(coord.cli,opt.orca,ev['item'],out['approval'],live_card['version'])
                        out['cardUpdate']='已提交原生待确认'
                    elif ev.get('choice')!='hold' and out['board']['status'] in ('in-progress','planned','canceled'):
                        approval.update(coord.cli,opt.orca,live_card,out)
                        out['cardUpdate']='已记录审批结论'
                except (ValueError,KeyError,TypeError,OSError,delivery.subprocess.SubprocessError) as err:
                    out['cardNotice']='本地已保存，核对原生卡后仅补缺，勿重复执行。'+str(err)[:160]
            if live_card and out.get('batch') and (ev['op']=='append' or out.get('nextAction')=='plan'):
                try:out['cardUpdate']=coord.update_batch(opt.orca,live_card,out,ev)
                except (ValueError,KeyError,TypeError,OSError,delivery.subprocess.SubprocessError) as err:
                    out['cardNotice']='本地已记录，核实原生卡后仅补缺，不重复追加。'+str(err)[:160]
        if tab and not out.get("duplicate"):
            out["tab"]=coord.open_tab(opt.orca,*tab)
        if opt.action in ("apply","account-clear") and not opt.sandbox and out.get("wake"):
            import coord
            for w in out["wake"]:
                try:w["delivery"]=schedule.deliver(home,opt.orca,w)
                except Exception as err:w["delivery"]="原操作已保存，通知结果待核实，勿重发原操作 "+str(err)[:350]
        if opt.action=="board":
            db.execute("BEGIN IMMEDIATE")
            data=rows(db)
            other=native_view(db,data)
            render(data,board,other)
            out["nativeOnly"]=len(other)
            db.commit()
        return out
if __name__=="__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stdin.reconfigure(encoding="utf-8")
    try:main()
    except (ValueError,TypeError,KeyError,sqlite3.Error,OSError,delivery.subprocess.SubprocessError) as e:
        print(dump({"error":str(e)}))
        sys.exit(2)
