"""Event-driven local Orca routing. Run only inside the owning manager chat."""
import argparse, json, os, re, sqlite3, subprocess, sys, tempfile
from pathlib import Path
import evolution, rd, ledger, projects, schedule, delivery, approval, routing_policy as policy

HOME=Path.home()/".orca-rd"
MANAGER="研发总负责人"

class CliError(ValueError):
    def __init__(self,error):
        self.code=error.get('code')
        super().__init__(rd.dump(error)[:700]+" 请先核对实际结果，不要重复发送")

def cli(exe,*args):
    selected=os.getenv("ORCA_CLI_COMMAND")
    if selected and exe:rd.need(os.path.normcase(exe)==os.path.normcase(selected),"使用 Orca 指定的 CLI")
    cmd=exe or selected or str(Path(os.getenv("LOCALAPPDATA",""))/"Programs/orca/resources/bin/orca.exe")
    p=subprocess.run([cmd,*map(str,args),"--environment","local","--json"],capture_output=True,timeout=45)
    obj=json.loads(p.stdout.decode("utf-8-sig"))
    if p.returncode or not obj.get("ok"):
        raise CliError(obj.get("error") or {})
    return obj["result"]

def verify_chat(exe,role,chat,item=None):
    found=cli(exe,"bot","chats","--bot",role)
    matches=[c for c in found["chats"] if c["id"]==chat and not c.get("home") and not c.get("closed")]
    rd.need(found.get("bot")==role and len(matches)==1,"未核实该岗位的独立在用聊天，保留原派工，禁止重复发送")
    if item is not None:
        label=matches[0].get("title") or ""
        label=re.sub(r"^"+re.escape(MANAGER)+r"\s*[:：]\s*","",label)
        tag=re.match(r"^(?:执行\s*)?#(\d+)\b",label)
        rd.need(tag and int(tag[1])==item,"首次派工须核实本单编号与岗位聊天标题，核对原消息，勿重发")

def preflight(exe,t,ev):
    """Only read Orca outside the database write transaction."""
    if ev["op"]=="reserve":
        role=rd.val(ev,"role")
        if role=="Worker":return
        rd.need(role in rd.SPECIALISTS,"仅向团队在用岗位派工，评审和裁决由本单负责人负责")
        bots=cli(exe,"bot","list")["bots"]
        matches=[b for b in bots if b["name"]==role]
        rd.need(role!=MANAGER and len(matches)==1 and not matches[0].get("paused"),"请先核实本机唯一可用的岗位 Bot")
        retry=t.get("handoffs",{}).get(role,{})
        target=ev.get("chat") or retry.get("chat") or t.get("chats",{}).get(role)
        if target and target!="new":
            verify_chat(exe,role,str(rd.UUID(target.removeprefix("orca_session_id:"))))
    elif ev["op"]=="attach":
        job=t["jobs"].get(rd.val(ev,"job"))
        rd.need(job and not job.get("ref"),"请先核实派工预留和已登记的回执")
        if "target" in job:
            rd.need(re.fullmatch(r"msg_[\w-]+",rd.val(ev,"ref")),"需要原始 Bot 派工消息 ID")
            chat=str(rd.UUID(rd.val(ev,"chat").removeprefix("orca_session_id:")))
            verify_chat(exe,job["role"],chat,t["item"] if job["target"]=="new" else None)
            return job["role"],chat

def open_tab(exe,role,chat):
    result=dict(role=role,chat=chat,opened=False)
    try:
        cli(exe,"bot","chats","open",chat,"--bot",role)
        result["opened"]=True
    except (ValueError,KeyError,OSError,subprocess.SubprocessError):
        result["notice"]="派工已登记，标签显示待核实。仅用 bot chats open 恢复显示，禁止重发任务"
    return result

def manager_item(exe,t,*,include_closed=False):
    """Find the exact card across native pages, never substitute a similarly titled item."""
    args=["bot","item","list","--bot",MANAGER,"--chat",t["coordinatorChat"],"--limit",100]
    if include_closed:args.append('--all')
    owner=cursor=None
    seen=set()
    while True:
        page=cli(exe,*args,*(('--cursor',cursor) if cursor else ()))
        rd.need(page.get("botName")==MANAGER and page.get('botId') and owner in (None,page['botId']),'未能核实原生主卡负责人')
        owner=page['botId']
        matches=[c for c in page['items'] if c['number']==t['item']]
        if matches:
            rd.need(len(matches)==1 and matches[0]['owner']['botId']==owner and
                    (matches[0].get('chat') or {}).get('id')==t['coordinatorChat'],'原生主卡聊天或负责人不符')
            return matches[0]
        cursor=page.get('nextCursor') or page.get('cursor')
        rd.need(cursor and cursor not in seen,'未找到协调聊天的在途主卡或游标重复，交由原协调者核实')
        seen.add(cursor)

def identity(exe):
    chats=cli(exe,"bot","chats","--bot",MANAGER)["chats"]
    me=[c for c in chats if c.get("self") and not c.get("closed")]
    rd.need(len(me)==1,"需从本机研发总负责人自己的聊天使用，不能代入其他会话")
    return me[0],{c["id"] for c in chats if not c.get("closed")}

def claim(db,k,parent,title):
    rd.need(bool(re.fullmatch(r"[\w.-]{1,120}",k)),"受理号只含文字、数字、点、短横或下划线")
    return db.execute("INSERT OR IGNORE INTO config VALUES(?,?)",
        ("intake:"+k,rd.dump(dict(intakeId=k,parentChat=parent,title=title,created=rd.now())))).rowcount

def intake(db,k):
    row=db.execute("SELECT data FROM config WHERE name=?",("intake:"+k,)).fetchone()
    rd.need(row,"未登记受理号")
    return json.loads(row[0])

def update(db,a):
    db.execute("UPDATE config SET data=? WHERE name=?",(rd.dump(a),"intake:"+a["intakeId"]))

def routes(db,entry=None):
    data=rd.rows(db)
    out=[{k:t[k] for k in ("item","title","project","projectId","entryChat","dependsOn","stage","priority","version","run","coordinatorChat","parentChat","requestRef","intakeId","smallBatch","workspaceWait") if k in t}
         |dict(active=len(t["jobs"]),waiting=list(rd.waits(t))) for t in data if t.get("coordinatorChat")]
    bound={t.get("intakeId") for t in data}
    pending=[json.loads(r[0]) for r in db.execute("SELECT data FROM config WHERE name LIKE 'intake:%'")]
    def visible(r):
        return entry is None or entry in (r.get("coordinatorChat"),r.get("parentChat"),r.get("entryChat"))
    return dict(routes=[r for r in out if visible(r)],
                starting=[r for r in pending if r["intakeId"] not in bound and visible(r)],
                ready=[r for r in rd.available(db,data) if visible(r)],
                occupied=sum(len(t["jobs"]) for t in data))

def mail(exe,chat,title,body,kind="handoff"):
    with tempfile.TemporaryDirectory(prefix="rd-message-") as folder:
        path=Path(folder)/"body.txt"
        path.write_text(body,encoding="utf8")
        return cli(exe,"orchestration","send","--type",kind,"--to","bot:"+MANAGER,
                   "--chat",chat,"--subject",title,"--body-file",path)

def start(exe,me,x,live=None):
    import environments
    link={}
    follow=None
    rd.val(x,'title',120)
    rd.val(x,'brief',6000)
    chat=me['id']
    k=rd.val(x,'intakeId',120)
    if x.get('workType')=='maintenance':rd.need(not x.get('nonProject'),'Git 维护须指定已登记项目')
    if not x.get('nonProject'):
        with ledger.transaction(HOME) as db:
            if projects.config(db).get('projects'):
                match=projects.resolve(db,chat,dict(intent='new',projectId=x.get('projectId')))
                if match.get('clarify'):return match
                pid=match['projectId']
                policy.route(x)
                if x.get('environment'):environments.select(db,pid,x['environment'])
                old=projects.get(db,'follow:'+k)
                if old:return dict(duplicate=True,check=old)
                if projects.get(db,'intake:'+k):return dict(duplicate=True,check=intake(db,k))
                follow=evolution.decide(db,pid,x,live,chat)
                if follow and 'link' in follow:
                    link['relatedItem']=follow['link']
                    follow=None
                if follow:
                    if 'continueItem' not in follow or follow['action']=='here':return follow
                    if live is None or follow['coordinatorChat'] not in live:return dict(checkRelated=[follow])
                    if x.get('source')=='user':projects.focus(db,chat,follow['continueItem'],'user')
                    projects.put(db,'follow:'+k,dict(follow,delivery='verify'))
    if follow:
        title=rd.val(x,'title',120)
        note=rd.val(x,'brief',6000)
        delta={k:x[k] for k in ('materials','environment','workType','size','hasUI','independentRequired') if k in x}
        if delta:note+='\n本轮参数 '+rd.dump(delta)
        body=(f"[RD-CONTINUE] 原事项 #{follow['continueItem']} v{follow['version']}。核对本轮用户授权、原卡和实际版本。"
             "仅咨询直接答。已验收的交付需继续时先恢复原生卡，再用 reopen 调整本期范围。未完成的在原单追加或变更。"
             "禁止重建原单、另开 Run 或重放派工。按本次消息关联回执。\n"+note)
        receipt=mail(exe,follow['coordinatorChat'],title,body)
        with ledger.transaction(HOME) as db:
            projects.put(db,'follow:'+k,dict(follow,delivery='sent',sentRef=receipt.get('messageId')))
        return dict(follow,sent=True,receipt=receipt)
    return start_new(exe,me,dict(x,**link))

def start_new(exe,me,x):
    k=rd.val(x,"intakeId",120)
    title=rd.val(x,"title",120)
    brief=rd.val(x,"brief",6000)
    with ledger.transaction(HOME) as db:
        binding={}
        if projects.config(db).get("projects") and not x.get("nonProject"):
            binding=projects.resolve(db,me["id"],dict(intent="new",projectId=x.get("projectId")))
            if binding.get("clarify"):return binding
        approval.policy(x)
        policy.route(x)
        if x.get('mode')=='report':rd.val(x,'scopeReason')
        rd.need(not (x.get('smallBatch') and x.get('exposure')=='high'),'高风险事项不参与合批')
        if projects.get(db,'intake:'+k):return dict(duplicate=True,check=intake(db,k))
        if x.get('smallBatch'):
            rd.need(x['smallBatch'] is True and binding.get('projectId') and x.get('mode','delivery')=='delivery','合办须先核实项目和交付边界')
            mine=routes(db,me['id'])
            pending=[a['intakeId'] for a in mine['starting'] if a.get('smallBatch') and a.get('projectId')==binding['projectId']]
            if pending:return dict(pendingBatch=pending)
            same=[a for a in mine['routes'] if a.get('smallBatch') and a.get('projectId')==binding['projectId']
                  and a['stage'] not in rd.CLOSED]
            if same:
                return dict(checkBatch=[{'item':a['item'],'coordinatorChat':a['coordinatorChat'],'stage':a['stage']} for a in same])
        if not claim(db,k,me["id"],title):
            return dict(duplicate=True,check=intake(db,k))
        record=intake(db,k)
        record.update(binding,delivery="verify",nonProject=x.get("nonProject") is True,smallBatch=x.get('smallBatch') is True)
        record["planning"]=approval.options(x)|policy.options(x)|intake_options(x)
        projects.put(db,"intake:"+k,record)
        if binding.get('projectId') and x.get('source')=='user':
            projects.put(db,'focus:'+me['id'],dict(projectId=binding['projectId'],intakeId=k))
    pid=binding.get("projectId","非项目")
    msg=(f"[RD-COORD] 项目 {pid}。 受理号 {k}。你是同一研发总负责人的独立需求协调者。此消息已分流，不再转派给自己。"
         "已给项目 ID 时直接按 references/actions.md 的 coord.py init 示例登记，不重复 resolve、mine、projects。非项目按 routing.md。"
         "仅你维护本单主卡、Run、派工和复验。按 rd-orchestrator/references/actions.md 用 rd.py next 和 act dispatch 给真实岗位 Bot 的独立聊天发 question，要求岗位在本聊天用普通文字记录进展和结论，禁止用临时 Worker 顶替。在卡片评论写可见的阶段结论，首句给出实际答案和未完成项。"
         "无需向入口重复报接单。用户在此直接提问时正常回答。完成后按原消息 ID 回一条带原生事项链接和具体结果的摘要，"
         "重大异常、跨单冲突或必要决策可提前上报。用户目标和边界如下。\n"+brief)
    if x.get('mode')=='report' and x.get('workType')=='verify':
        msg+='\n本单为独立测试报告。直接用 actions.md 的选测快捷方式和 act report 收尾。已指定来源和编号则不要重新编写基础 cases 或重复派单。'
    if record.get('smallBatch'):msg+='\n同项目小项合办，统一计划、按岗分批提交和整批验收，保留逐项清单。'
    if x.get('workType')=='maintenance':
        msg+='\n本地 Git 维护独立关联原卡。按 actions.md 维护示例 plan、workspace、dispatch、review、finish。不重开原需求，不改项目登记。'
    if record['planning']:
        msg+='\n本单计划参数 '+rd.dump(record['planning'])
        if x.get('workType')!='maintenance':msg+='。按 approval-manager 在原卡处理。'
    receipt=mail(exe,"new",title,msg)
    with ledger.transaction(HOME) as db:
        a=intake(db,k)
        a["delivery"]="sent"
        ids=set(re.findall(r'\bmsg_[\w-]+',json.dumps(receipt)))
        if len(ids)==1:a["sentRef"]=ids.pop()
        update(db,a)
    return dict(intakeId=k,sent=True,receipt=receipt)

def prepare(db,me,x):
    chat=me["id"]
    rd.need(not me["home"],"Home 只受理和汇总，请用 open 分流")
    k=rd.val(x,"intakeId",120)
    title=rd.val(x,"title",120)
    ref=x.get("requestRef")
    data=rd.rows(db)
    old=next((t for t in data if t.get("intakeId")==k or t.get("coordinatorChat")==chat),None)
    if old:return dict(duplicate=True,item=old["item"],coordinatorChat=old["coordinatorChat"])
    require=rd.need
    require(not projects.get(db,'entry:'+chat),'项目入口只用 open')
    if not ref:
        claim(db,k,chat,title)
    a=intake(db,k)
    if a.get('sentRef'):require(ref==a['sentRef'],'原交接消息不符')
    if projects.config(db).get('projects') and not (a.get('nonProject') or (not ref and x.get('nonProject') is True)):
        pid=projects.match(db,x.get('projectId') or a.get('projectId') or x['project'])
        require(not a.get('projectId') or a['projectId']==pid,'上游项目与本次不一致')
        require(projects.match(db,x['project'])==pid,'项目名不一致')
        projects.registry(db,pid)
        a['projectId']=pid
    rd.need(a["title"]==title,"请沿用受理标题")
    if ref:
        rd.need(re.fullmatch(r"msg_[\w-]+",ref) and a["parentChat"]!=chat,"需要原始协调消息 ID")
        rd.need(not a.get("requestRef") or ref==a["requestRef"],"原消息不一致")
    else:
        rd.need(a["parentChat"]==chat,"该需求应在单独的接收会话中受理")
    for (raw,) in db.execute("SELECT data FROM config WHERE name LIKE 'intake:%'"):
        record=json.loads(raw)
        rd.need(record["intakeId"]==k or (record.get("coordinatorChat")!=chat and
                 (not ref or record.get("requestRef")!=ref)),"另有受理记录，先查 routes")
    rd.need(not a.get("coordinatorChat") or a["coordinatorChat"]==chat,"已由其他会话接手")
    if a.get("coordinatorChat") and not x.get("existing"):
        return dict(duplicate=True,check=a)
    a["coordinatorChat"]=chat
    if ref:a["requestRef"]=ref
    update(db,a)
    return a

def intake_options(x):
    if 'topic' in x:policy.safe(x['topic'],96)
    return {k:x[k] for k in ('environment','topic','relatedItem','independentRequired','mode','scopeReason') if k in x}

def init(exe,me,x):
    criteria=rd.names(x,"criteria")
    project=rd.val(x,"project")
    done=rd.val(x,"doneMeans",3000)
    priority=x.get("priority","P2")
    rd.need(priority in ("P0","P1","P2","P3"),"无效优先级")
    extra={}
    rd.need(x.get("mode","delivery") in ("delivery","report"),"mode 仅支持 delivery 或 report")
    if x.get("mode","delivery")=="report":extra=dict(mode="report",scopeReason=rd.val(x,"scopeReason"))
    with ledger.transaction(HOME) as db:
        a=prepare(db,me,x)
        configured=a.get('planning',{})
        opts=approval.options(x)|policy.options(x)|intake_options(x)
        rd.need(all(k not in configured or v==configured[k] for k,v in opts.items()),'入口分级和审批范围有变化，先核实原始受理')
        extra.update(configured|opts)
        if extra.get('mode')=='report':rd.val(extra,'scopeReason')
        if a.get('projectId') and not a.get('duplicate'):
            import environments
            if extra.get('environment'):environments.select(db,a['projectId'],extra['environment'])
            if extra.get('relatedItem'):
                related=projects.tickets(db).get(extra['relatedItem'])
                rd.need(related and related.get('projectId')==a['projectId'],'原单项目不符')
        for field in ('checks','touches'):
            if field in x:extra[field]=x[field]
        policy.begin({'criteria':criteria},dict(extra,smallBatch=a.get('smallBatch') or x.get('smallBatch')))
        approval.policy(dict(extra,smallBatch=a.get('smallBatch') or x.get('smallBatch')))
        if not a.get('duplicate') and (a.get('smallBatch') or x.get('smallBatch')):
            rd.need(a.get('projectId') and not extra.get('mode') and x.get('smallBatch',True) is True,'合办须先核实项目和交付边界')
    if a.get("duplicate"):return a
    if x.get("existing"):
        item=cli(exe,"bot","item","show",int(x["existing"]))["item"]
    else:
        destination="最初提出需求的聊天" if a.get("requestRef") else "当前聊天"
        description=f"{project} · {a['title']}\n\n进度和验收结论见本事项评论。最终答复回到{destination}。"
        result=cli(exe,"bot","item","add","--title",a["title"],"--description",description,
                   "--done-means",done,"--status","planned")
        item=result.get("item",result)
    rd.need(item.get("chat",{}).get("id")==me["id"] and item.get("title")==a["title"] and
            item.get("status")=="planned","请核对原生卡归属和状态，勿重建，核实后用 existing")
    n=item["number"]
    e=dict(op="new",item=n,event="intake-"+a["intakeId"],intakeId=a["intakeId"],coordinatorChat=me["id"],
           project=project,title=a["title"],priority=priority,criteria=criteria,**extra)
    if a.get('projectId'):e.update(projectId=a['projectId'])
    if a.get('smallBatch') or x.get('smallBatch') is True:e.update(smallBatch=True)
    if a.get("requestRef"):e.update(parentChat=a["parentChat"],requestRef=a["requestRef"])
    with ledger.transaction(HOME) as db:
        out=rd.mutate(db,e,actor=me["id"])
        if e.get('projectId') and not e.get('requestRef'):projects.focus(db,me['id'],n,'user')
        elif e.get('projectId') and (projects.get(db,'focus:'+a['parentChat']) or {}).get('intakeId')==a['intakeId']:
            projects.focus(db,a['parentChat'],n,'user')
    run=cli(exe,"orchestration","run-create","--objective",f"#{n} "+a["title"])
    r=run.get("run",run)
    rid=r if isinstance(r,str) else r.get("runId") or r.get("id")
    if not rid or not str(rid).startswith("run_"):return dict(out,bindManually=run)
    with ledger.transaction(HOME) as db:
        out=rd.mutate(db,dict(op="bind",item=n,event=f"bind-{n}",version=1,rev=out["rev"],run=rid),actor=me["id"])
    result=dict(out,run=rid,coordinatorChat=me["id"],strategy=policy.route(extra))
    # Only label a new, automatically titled handoff. Never overwrite a custom tab.
    if a.get('requestRef') and not x.get('existing') and me.get('title')==a['title']:
        label=f"协作 #{n} · {a['title']}"[:80]
        try:
            cli(exe,'chat','rename','--session',me['id'],'--name',label)
            result['chatLabel']=label
        except (ValueError,TypeError,OSError,subprocess.SubprocessError,KeyError):
            result['labelNotice']='协作标题未确认，事项已登记，无需重新建卡'
    return result

def update_batch(exe,card,out,ev):
    # Preserve user-written completion conditions and let Orca reject a stale write.
    batch=out['batch']
    if ev['op']=='append':
        label='并入本批' if out['placement']=='current' else '排入下一批'
        changed='、'.join(rd.names(ev,'criteria'))
        msg=f"{label} · {changed}。{ev['note']}"
        rd.need('doneMeans' in card,'原生验收条件未读全，请核对原卡')
        goal=(card['doneMeans'] or '').rstrip()+'\n新增验收项 · '+changed
        opts=['--done-means',goal]
    else:
        msg=f"上一批已通过，开始第 {batch['passed']+1} 批。"
        opts=[]
    msg+='\n本批 · '+'、'.join(batch['criteria'])
    if batch['nextBatch']:msg+='\n下一批 · '+'、'.join(batch['nextBatch'])
    cli(exe,'bot','item','set',out['item'],'--expected-version',card['version'],*opts,'--comment',msg)
    return '已更新原卡'

def signal(exe,w):
    n=w["item"]
    chat=w["coordinatorChat"]
    me,live=identity(exe)
    rd.need(chat in live and chat!=me["id"],"目标聊天不在线，先核实原事项")
    with ledger.transaction(HOME) as db:
        if w not in rd.available(db,rd.rows(db)):return "已变化，无需唤醒"
    if w.get('step')=='workspace':
        mail(exe,chat,f"#{n} 主工作区可重查",f"[RD-READY] #{n} v{w['version']} 核实 workspaceWait 后按原 mode 重试 workspace，成功后继续，不另开树。")
        return "已通知"
    if w.get("step")=="integrate":
        mail(exe,chat,f"#{n} 集成可重查",f"[RD-READY] #{n} v{w['version']} 核对本单集成队列，仍符合条件才执行 integrate 和回归。无需回复通知者。")
        return "已通知"
    mail(exe,chat,f"#{n} 等待资源可重查",f"[RD-READY] #{n} v{w['version']} 的 {w['job']} 可重查。"
        "仅按本会话原单 show 和 coord.py mine 核实等待项，按原资源重新 reserve，成功才派工。"
        "已在途、已结、暂停或版本变化则忽略。这是资源通知，不建单、不反馈给通知者。")
    return "已通知"

def transfer(db,me,live,x,card):
    n=int(x['item'])
    t=projects.tickets(db)[n]
    old=t.get('coordinatorChat')
    new=me['id']
    rd.need(old==x.get('previous') and old not in live and x.get('stopped') is True and not me['home'],
            '原协调者仍可用或未确认停止，请恢复原聊天')
    rd.need(card['number']==n and card['chat']['id']==new and card['title']==t['title'] and
            card['status'] in ('in_progress','in-progress','waiting','planned') and card['version']==x['nativeVersion'],
            '原生卡归属未转移或版本不符，禁止新建替代卡或冒领')
    rd.need(t['rev']==x['rev'] and t['run']==x['run'] and x.get('runVerified') is True and
            t['stage'] not in rd.CLOSED and not projects.get(db,'entry:'+new),'Run、协调权或版本不符')
    rd.need(not any(new==r.get('coordinatorChat') or new in r.get('usedChats',[]) for r in rd.rows(db)),'需空闲独立会话')
    t.setdefault('coordinatorHistory',[]).append(old)
    if t.get('entryChat')==old:t['entryChat']=new
    t.update(coordinatorChat=new,rev=t['rev']+1,updated=rd.now())
    db.execute("UPDATE tickets SET data=? WHERE id=?",(rd.dump(t),n))
    db.execute("INSERT INTO events VALUES(?,?,?,?)",(rd.val(x,'event'),n,rd.now(),rd.dump(dict(op='transfer',previous=old,chat=new))))
    rd.import_native(db,dict(botId=card['owner']['botId'],items=[card]))
    return dict(item=n,rev=t['rev'],review='核对原 Run、在途和检查点后继续')

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("action",choices=["open","init","here","mine","project","resolve","focus","recover","reconcile","projects","review"])
    parser.add_argument("--orca")
    args=parser.parse_args()
    if args.action=='projects':
        with ledger.transaction(HOME) as db:
            return [delivery.inspect(projects.registry(db,k)) for k in projects.config(db)['projects']]
    me,live=identity(args.orca)
    if args.action=="here":return dict(chat=me["id"],home=me["home"])
    if args.action=="mine":
        with ledger.transaction(HOME) as db:
            chat=me['id']
            result=routes(db,chat)
            limit=schedule.policy(db).get("summaryLimit",24)
            closed=[r for r in result['routes'] if r['stage'] in rd.CLOSED]
            result['routes']=[r for r in result['routes'] if r['stage'] not in rd.CLOSED]+sorted(closed,key=lambda r:-r['item'])[:limit]
            if len(closed)>limit:result['moreClosed']=dict(count=len(closed)-limit,full='rd.py routes')
            return dict(result,chat=chat,home=me["home"],projectId=projects.get(db,'entry:'+chat),focus=projects.get(db,'focus:'+chat))
    if args.action=='reconcile':
        import turn_cleanup
        inspected=turn_cleanup.inspect(HOME,args.orca,apply=True)
        with ledger.transaction(HOME) as db:
            pending=schedule.reconcile(db)
            data=rd.rows(db)
            missing=[dict(item=t['item'],job=j) for t in data for j,v in t['jobs'].items() if not v['ref']]
            own=[t for t in data if t.get("coordinatorChat")==me["id"]]
            followup=[dict(item=t["item"],stage=t["stage"],status=schedule.native(db,t["item"]).get("status"),
                           needsRun=not t["run"],cleanup=delivery.pending_tree(t)) for t in own]
            starters=routes(db,me['id'])['starting']
        for notice in pending:
            if notice['status']=='pending' and notice['target']['coordinatorChat']!=me['id']:
                notice['delivery']=schedule.deliver(HOME,args.orca,notice['target'])
        return dict(wakes=pending,unattached=missing,followup=followup,starting=starters,turns=inspected)
    x=json.loads(sys.stdin.buffer.read().decode("utf-8-sig"))
    if args.action=="init":return init(args.orca,me,x)
    if args.action in ('project','focus','resolve','review'):
        with ledger.transaction(HOME) as db:
            if args.action=='project':
                rd.need(not me['home'] and 'projectId' in x,'Home 保持全局，解绑显式传 null')
                return projects.bind(db,me['id'],x['projectId'])
            if args.action=='focus':return projects.focus(db,me['id'],x['item'],x['source'])
            if args.action=='review':
                key='wake:'+rd.val(x,'id')
                r=projects.get(db,key)
                rd.need(r and r['status']=='verify' and x.get('confirmedAbsent') is True and
                        r['target']['coordinatorChat'] in live and r['target']['coordinatorChat']!=me['id'],'请先核实未送达及收件人')
                r['status']='pending'
                projects.put(db,key,r)
                return dict(pending=r['id'])
            return projects.resolve(db,me['id'],x)
    if args.action=='recover':
        card=cli(args.orca,'bot','item','show',int(x['item']))['item']
        with ledger.transaction(HOME) as db:
            return transfer(db,me,live,x,card)
    out=[]
    if isinstance(x,list) and len(x)>1:
        # A simultaneous batch has no implied "last" user selection.
        x=[dict(a,source='batch') for a in x]
        with ledger.transaction(HOME) as db:
            targets=[projects.resolve(db,me['id'],dict(intent='new',projectId=a.get('projectId'))) for a in x]
            for a,b in zip(x,targets):
                if b.get('projectId'):a['projectId']=b['projectId']
            projects.put(db,'focus:'+me['id'],None)
    for a in x if isinstance(x,list) else [x]:
        try:out.append(start(args.orca,me,a,live))
        except (OSError,ValueError,subprocess.SubprocessError,KeyError) as e:out.append(dict(error=str(e)))
    return out

if __name__=="__main__":
    sys.stdout.reconfigure(encoding="utf8")
    try:
        result=main()
        print(rd.dump(result))
        if isinstance(result,list) and any("error" in r for r in result):sys.exit(2)
    except (ValueError,TypeError,OSError,KeyError,sqlite3.Error,subprocess.SubprocessError) as e:
        print(rd.dump(dict(error=str(e))))
        sys.exit(2)
