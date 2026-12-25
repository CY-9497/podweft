"""User-triggered recovery of local Orca R&D work. Never dispatch jobs or edit tickets here."""
import argparse
from collections import Counter
from contextlib import closing, contextmanager
import json
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
import tempfile
import time
import uuid

import coord
import projects
import rd
import schedule

ERRORS=(ValueError, TypeError, KeyError, OSError, sqlite3.Error, subprocess.SubprocessError)
OUTCOMES=("continued","running","waiting","blocked","done")
PREFIX="recovery-notice:"

@contextmanager
def ledger(write=False):
    # Do not create a missing ledger or sweep any browser/account leases during discovery.
    uri=(coord.HOME/"state.sqlite").as_uri()+("?mode=rw" if write else "?mode=ro")
    with closing(sqlite3.connect(uri,uri=True,timeout=10)) as db:
        db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        yield db
        db.commit()

def inventory(exe):
    args=("bot","item","list","--bot",coord.MANAGER,"--all","--limit","100")
    cards={}
    seen=set()
    owner=None
    cursor=None
    while True:
        page=coord.cli(exe,*args,*(("--cursor",cursor) if cursor else ()))
        rd.need(page["botName"]==coord.MANAGER and page["botId"] and
                (not owner or owner==page["botId"]),"负责人身份发生变化")
        owner=page["botId"]
        for card in page["items"]:
            n=card["number"]
            rd.need(type(n)==int and n>0 and n not in cards,"分页存在重复或无效事项，请重新只读核对")
            cards[n]=card
        cursor=page.get("nextCursor") or page.get("cursor")
        if not cursor:return owner,cards
        rd.need(cursor not in seen,"原生事项分页游标重复")
        seen.add(cursor)

def check_owner(db,owner):
    row=db.execute("SELECT data FROM config WHERE name='bot'").fetchone()
    rd.need(not row or row[0]==owner,"台账属于其他负责人，请核对本机团队")

def signature(t):
    return [t.get("coordinatorChat"),t["run"],t["version"],t["rev"]]

def disposition(db,t,card,owner,live,data):
    stage=t["stage"]
    chat=t.get("coordinatorChat")
    if stage in rd.CLOSED:return "review","本地已结，核对原生状态或待回收工作区"
    if stage in rd.HOLD or t.get("recoveryLimit"):return "hold",rd.PHASES.get(stage,stage)
    if stage not in rd.PHASES:return "review","阶段未知"
    if not card or card["number"]!=t["item"]:return "review","缺少对应原生卡"
    assigned=card.get("assignee") or {}
    if ((card.get("owner") or {}).get("botId")!=owner or assigned.get("botId")!=owner
            or assigned.get("kind")!="bot"):return "review","卡片归属或指派不符"
    dest=card.get("chat") or {}
    if not chat or chat not in live or dest.get("id")!=chat or dest.get("gone"):
        return "review","原协调会话未确认或已变更"
    if not t["run"]:return "review","未绑定 Run，先查已有记录"
    if card.get("title")!=t["title"]:return "review","原生标题变化"
    if card.get("snoozedUntil") and card["snoozedUntil"]>time.time()*1000:return "hold","原生事项暂缓"
    status=card.get("status","").replace("_","-")
    if status in ("needs-you","canceled","done"):return "hold","原生 "+status
    if status=="planned" and (stage!="queued" or t.get("startedNative")):return "hold","原生计划中，核实暂停"
    if status=="waiting" and not rd.waits(t) and not t.get("workspaceWait"):return "hold","等待外部条件"
    if status not in ("in-progress","planned","waiting"):return "review","原生状态未知"
    if type(card.get("version"))!=int or card["version"]<1:return "review","原生版本未知"
    versions=[x for x in (t.get("nativeVersion"),schedule.native(db,t["item"]).get("nativeVersion")) if x is not None]
    if any(v>card["version"] for v in versions):return "review","原生版本过旧"
    if t.get("nativeVersion") is not None and card["version"]!=t["nativeVersion"]:
        return "review","原生卡有未核实的更新，先比对活动与原单"
    if status=="planned" and (not versions or card["version"]!=t.get("nativeVersion")):
        return "review","原生计划状态未同步，先辨明是否主动暂停"
    if schedule.prerequisites(t,data) and not t["jobs"] and not t.get("checkStop"):
        return "hold","等待前置事项或版本确认"
    return "inspect","仅通知原协调者核对在途、检查点和实际结果"

def classify(db,t,card,owner,live,data):
    n=t["item"]
    status,reason=disposition(db,t,card,owner,live,data)
    result=dict(item=n,stage=t["stage"],rev=t["rev"],status=status,reason=reason,jobs=len(t["jobs"]),
                unattached=sum(not j.get("ref") for j in t["jobs"].values()),
                checkStop=len(t.get("checkStop",{})))
    rec=projects.get(db,PREFIX+str(n))
    if rec and rec["status"]!="resolved":
        result.update(notice=rec["notice"],noticeStatus=rec["status"])
        if rec.get("message"):result["message"]=rec["message"]
        if rec.get("outcome"):result["outcome"]=rec["outcome"]
        if status=="inspect":
            if rec["status"] in ("verify","notified") and (
                    rec["signature"]!=signature(t) or rec["nativeVersion"]!=card["version"]):
                result.update(status="review",reason="原通知已过期，核实原消息后处理")
            else:
                result.update(status=rec["status"],reason="已有恢复记录，请核实原消息和回执")
    return result

def discover(owner,cards,live):
    with ledger() as db:
        check_owner(db,owner)
        data=rd.rows(db)
        known={t["item"] for t in data}
        bound={t.get("intakeId") for t in data}
        starting=[]
        for raw, in db.execute("SELECT data FROM config WHERE name LIKE 'intake:%'"):
            a=json.loads(raw)
            if a["intakeId"] not in bound:
                starting.append({k:a[k] for k in ("intakeId","delivery","coordinatorChat","sentRef") if k in a})
        items=[]
        closed=0
        for t in data:
            card=cards.get(t["item"])
            temporary=t.get("temporary") or t.get("workspace") or {}
            cleanup=temporary.get("kind")=="temporary" and not temporary.get("removed")
            if t["stage"] in rd.CLOSED and not cleanup and (not card or card.get("status")==t["stage"]):
                rec=projects.get(db,PREFIX+str(t["item"]),{})
                if rec.get("status") not in ("verify","notified","checking"):
                    closed+=1
                    continue
            items.append(classify(db,t,card,owner,live,data))
        for n,c in cards.items():
            if n not in known and c.get("status") not in rd.CLOSED:
                items.append(dict(item=n,status="review",reason="仅原生事项，核实原聊天，不重复建单"))
        # Include reports for cards closed before their coordinator could reply.
        pending=[]
        for raw, in db.execute("SELECT data FROM config WHERE name LIKE ?",(PREFIX+"%",)):
            rec=json.loads(raw)
            if rec["status"]=="reported" and not rec.get("confirmed"):
                pending.append({k:rec[k] for k in ("item","notice","message","outcome","updated")})
        return dict(items=items,starting=starting,closed=closed,pendingReports=pending)

def send(exe,n,record):
    token=record["notice"]
    text=(f"[RD-RECOVER] #{n} 恢复核对，notice={token}。只处理本单，不分流。"
          "先读 task-recovery 的全局恢复流程，使用本条原始消息 ID 执行 take。"
          "仅领取成功后核实原 Run、在途、检查点及副作用，按原授权补缺。"
          "结果不明不重放。finish 后按本条消息关联回复一次真实结论。")
    path=Path(tempfile.gettempdir())/("rd-recover-"+token+".txt")
    with path.open("x",encoding="utf8") as f:f.write(text)
    receipt=coord.cli(exe,"orchestration","send","--to","bot:"+coord.MANAGER,
                      "--chat",record["signature"][0],"--type","question",
                      "--subject",f"核对 #{n} 中断现场","--body-file",path)
    ids=set(re.findall(r"\bmsg_[\w-]+",json.dumps(receipt)))
    rd.need(len(ids)==1,"发送结果待核对")
    path.unlink(missing_ok=True)
    return ids.pop()

def notify_one(exe,n,owner,home,listed,rev):
    # A live item and a fresh ledger read fence changes since the paginated scan.
    actor,live=coord.identity(exe)
    rd.need(actor["home"] and actor["id"]==home,"入口已变更")
    card=coord.cli(exe,"bot","item","show",n)["item"]
    key=PREFIX+str(n)
    with ledger(True) as db:
        check_owner(db,owner)
        data=rd.rows(db)
        t=next((t for t in data if t["item"]==n),None)
        rd.need(t and t["rev"]==rev,"扫描后台账已变化")
        row=classify(db,t,card,owner,live-{home},data)
        if row["status"]!="inspect":return row
        rd.need(card["version"]==listed["version"],"扫描后原生版本已变化")
        rec=dict(item=n,status="verify",notice=uuid.uuid4().hex,signature=signature(t),owner=owner,
                 nativeVersion=card["version"],at=rd.now())
        projects.put(db,key,rec)
    # Commit the uncertainty marker first. Never hold SQLite during an Orca call.
    try:
        message=send(exe,n,rec)
    except ERRORS:
        return dict(row,status="verify",notice=rec["notice"],reason="投递结果未知，先核对原消息，禁止重发")
    with ledger(True) as db:
        current=projects.get(db,key)
        rd.need(current["notice"]==rec["notice"],"恢复批次已变更")
        if current["status"]=="verify":
            current.update(status="notified",message=message)
            projects.put(db,key,current)
        if current.get("outcome"):row["outcome"]=current["outcome"]
        return dict(row,status=current["status"],notice=rec["notice"],message=message,
                    reason="原协调者回执为准")

def inspect_all(exe,notify,item=None):
    if notify:
        me,live=coord.identity(exe)
        rd.need(me["home"],"仅研发总负责人 Home 可发起全局恢复")
        live.discard(me["id"])
    else:
        chats=coord.cli(exe,"bot","chats","--bot",coord.MANAGER)["chats"]
        live={c["id"] for c in chats if not c.get("closed") and not c.get("home")}
    owner,cards=inventory(exe)
    result=discover(owner,cards,live)
    if notify:
        for i,row in enumerate(result["items"]):
            if row["status"]!="inspect" or (item is not None and item!=row["item"]):continue
            n=row["item"]
            try:result["items"][i]=notify_one(exe,n,owner,me["id"],cards[n],row["rev"])
            except ERRORS:
                row.update(status="review",reason="核对失败或记录变化，先 scan 查明投递状态")
    return dict(result,counts=dict(Counter(r["status"] for r in result["items"])))

def transition(args):
    n=args.item
    key=PREFIX+str(n)
    me,live=coord.identity(args.orca)
    with ledger() as db:
        prior=projects.get(db,key)
        rd.need(prior and prior["notice"]==args.notice,"通知已失效或不存在")
        rd.need(me["home"] if args.action in ("resolve","confirm") else
                not me["home"] and me["id"]==prior["signature"][0],"非本次恢复所属聊天")
    if args.action=="take" or (args.action=="resolve" and args.proof=="stale"):
        card=coord.cli(args.orca,"bot","item","show",n)["item"]
    if args.action=="take":
        run=prior["signature"][1]
        response=coord.cli(args.orca,"orchestration","run-show","--id",run)
        info=response.get("run",response)
        rd.need((info.get("runId") or info.get("id"))==run,"原 Run 不符")
    with ledger(True) as db:
        rec=projects.get(db,key)
        rd.need(rec and rec["notice"]==args.notice,"通知已更新")
        check_owner(db,rec["owner"])
        t=projects.tickets(db)[n]
        sig=signature(t)
        rd.need(sig[:3]==rec["signature"][:3] or args.action in ("resolve","confirm"),"原单、Run 或版本已变化")
        if args.action=="take":
            rd.need(rec["status"] in ("verify","notified"),"已领取或结案，不重复执行")
            rd.need(re.fullmatch(r"msg_[\w-]+",args.message) and rec.get("message",args.message)==args.message,
                    "需使用本次真实消息 ID")
            rd.need(sig==rec["signature"] and card["version"]==rec["nativeVersion"],"投递后状态变化，重新核对")
            state,reason=disposition(db,t,card,rec["owner"],live,rd.rows(db))
            rd.need(state=="inspect",reason)
            rec.update(status="checking",message=args.message)
        elif args.action=="finish":
            rd.need(rec["status"]=="checking","未领取或已报告")
            rd.need(args.outcome!="done" or t["stage"]=="done","尚未完成验收")
            rd.need(args.outcome not in ("continued","running") or t["stage"] not in rd.HOLD|rd.CLOSED,
                    "暂停或已结，不能报告续跑")
            if args.outcome=="running":
                rd.need(any(j.get("ref") for j in t["jobs"].values()),"缺少在途执行引用")
            if args.outcome=="continued":
                rd.need(sig!=rec["signature"] and not t.get("checkStop") and
                        all(j.get("ref") for j in t["jobs"].values()),"缺少续办进度或仍有待查派工")
            rec.update(status="reported",outcome=args.outcome,signature=sig)
        elif args.action=="confirm":
            rd.need(rec["status"]=="reported" and args.message==rec["message"],"原恢复回执不匹配")
            rec["confirmed"]=True
        else:
            states={"absent":{"verify"},"stopped":{"verify","notified","checking"},"settled":{"reported"},
                    "stale":{"verify","notified"}}
            rd.need(rec["status"] in states[args.proof],"复核结论与原通知状态不符")
            if args.proof=="stopped" and rec["status"]=="verify":
                rd.need(re.fullmatch(r"msg_[\w-]+",args.message or ""),"需补充核实过的原消息 ID")
                rec["message"]=args.message
            if args.proof=="settled":rd.need(rec.get("confirmed"),"先核实并确认上轮报告")
            if args.proof=="stale":
                rd.need(sig!=rec["signature"] or (card["number"]==n and card["version"]!=rec["nativeVersion"]),
                        "通知未失效，请核实真实投递状态")
            rec.update(status="resolved",proof=args.proof)
        rec["updated"]=rd.now()
        projects.put(db,key,rec)
        return dict(item=n,status=rec["status"],**{k:rec[k] for k in ("message","outcome") if k in rec})

def main(argv=None):
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--orca")
    commands=parser.add_subparsers(dest="action",required=True)
    for op in ("scan","notify","take","finish","confirm","resolve"):
        cmd=commands.add_parser(op)
        if op=="notify":cmd.add_argument("--item",type=int)
        if op in ("scan","notify"):continue
        cmd.add_argument("item",type=int)
        cmd.add_argument("--notice",required=True)
        if op in ("take","confirm","resolve"):cmd.add_argument("--message",required=op!="resolve")
        if op=="finish":cmd.add_argument("--outcome",required=True,choices=OUTCOMES)
        if op=="resolve":cmd.add_argument("--proof",required=True,choices=("absent","stopped","settled","stale"))
    args=parser.parse_args(argv)
    if args.action in ("scan","notify"):return inspect_all(args.orca,args.action=="notify",getattr(args,"item",None))
    return transition(args)

if __name__=="__main__":
    sys.stdout.reconfigure(encoding="utf8")
    try:print(rd.dump(main()))
    except ERRORS as e:
        print(rd.dump(dict(error=type(e).__name__,detail=str(e)[:220] if type(e)==ValueError else "请核对原生事项与本机台账，勿盲目重发")))
        sys.exit(2)
