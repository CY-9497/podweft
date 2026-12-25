"""Reconcile orphaned Bot turns on a real scheduler event, never on elapsed time."""
import datetime, subprocess, sqlite3
import projects, schedule, ledger

def readonly(t,j):
    resources=j.get('resources',[])
    return (t.get('workspace',{}).get('mode')=='read' and resources
            and all(r.startswith(('slot:','service-read:')) for r in resources)
            and not any(j.get(k) for k in ('accountPool','account','parentRef','taskId','buildTool','before','after'))
            and j.get('environmentMode') in (None,'read') and j.get('dataMode') in (None,'read'))

def receipt(t,j,mail):
    """Match the platform no-answer response to the original question, not a subject or keyword."""
    source='orca_session_id:'+t['coordinatorChat']
    dest='orca_session_id:'+j['chat']
    run=t['run']
    sent=[m for m in mail if m.get('id')==j['ref'] and m.get('run_id')==run
          and m.get('type')=='question' and m.get('from_handle')==source and m.get('to_handle')==dest]
    replies=[m for m in mail if m.get('thread_id')==j['ref']]
    if len(sent)!=1 or len(replies)!=1:return
    r=replies[0]
    role=j['role']
    if (r.get('run_id')==run and r.get('type')=='status' and r.get('from_handle')==dest
        and r.get('to_handle') in (source,'run:'+run) and r.get('delivered_at') and not r.get('payload')
        and r.get('sequence',0)>sent[0]['sequence']
        and r.get('body')==f"{role} ended its turn without answering your question, so do it yourself or tell your owner that {role} couldn't take it."):
        return r.get('id')

def probe(exe,t,j):
    import coord
    call=lambda *a:coord.cli(exe,*a)
    box=call('orchestration','inbox','--run',t['run'],'--full','--limit',100)
    reply=receipt(t,j,box['messages'])
    if not reply:return
    if not readonly(t,j):return {'inspect':'有写入或身份等资源，保留占用'}
    page=call('bot','chats','--bot',j['role'],'--all')
    if page.get('bot')!=j['role'] or page.get('truncated'):return
    if any(x['id']==j['chat'] and not x.get('closed') for x in page['chats']):
        return {'inspect':'聊天仍可用，核实后由原协调者处理'}
    try:
        call('agent','show','orca_session_id:'+j['chat'])
        return {'inspect':'仍能定位会话，请核查执行状态'}
    except coord.CliError as e:
        if e.code!='agent_unknown':raise
    card=coord.manager_item(exe,t,include_closed=True)
    if card['title']==t['title']:return dict(card=card,reply=reply)

def retire(db,expected,key,proof):
    import rd
    t=projects.tickets(db).get(expected['item'])
    if t!=expected or t['stage'] in rd.CLOSED|rd.HOLD or t.get('approval'):return False
    j=t['jobs'][key]
    if not readonly(t,j) or not j.get('chat') or not j.get('ref'):return False
    if any(x.get('parentRef')==j['ref'] for group in
           (t['jobs'],rd.waits(t),t.get('handoffs',{}),t.get('checkStop',{})) for x in group.values()):return False
    card=proof['card']
    if card['version']<schedule.native(db,t['item']).get('nativeVersion',0):return False
    closed=card['status'] in rd.CLOSED
    if closed and (len(t['jobs'])>1 or rd.waits(t) or t.get('checkStop') or t.get('handoffs')):return False
    before=rd.available(db,rd.rows(db))
    rd.import_native(db,dict(botId=card['owner']['botId'],items=[card]))
    note='原岗位本轮无答复且会话已失效。只读名额已释放，未交付。'
    ts=rd.now()
    ev=dict(op='release',job=key,item=t['item'],rev=t['rev'],version=t['version'],ref=j['ref'],
            event='orphan-'+proof['reply'],confirmed=True,completed=False,note=note,
            source='scheduler',replyRef=proof['reply'])
    rd.apply(t,ev,rd.rows(db),db)
    t['rev']+=1
    t.update(updated=ts,nativeVersion=card['version'])
    if closed:
        # Native closure never grants a PASS or satisfies a delivery prerequisite.
        t.pop('checkStop',None)
        t.update(stage=card['status'],synced=t['rev'],owner='研发总负责人',externalClosure=True,
                 next='原生事项已结束。本轮缺少交付证据，未判通过。')
        ev['externalClosure']=card['status']
    else:
        t['next']=note+'原负责人核实检查点后按 checked 接续。'
    db.execute('UPDATE tickets SET data=? WHERE id=?',(rd.dump(t),t['item']))
    db.execute('INSERT INTO events VALUES(?,?,?,?)',(ev['event'],t['item'],ts,rd.dump(ev)))
    schedule.notifications(db,before,rd.available(db,rd.rows(db)))
    return True

def inspect(home,exe=None,*,apply=False,only=None,pressure=False):
    """Orca I/O happens outside SQLite write transactions. Unknowns never free a slot."""
    from contextlib import closing
    out=[]
    with closing(sqlite3.connect((home/'state.sqlite').as_uri()+'?mode=ro',uri=True)) as db:
        rows=projects.tickets(db)
        if pressure and sum(len(t['jobs']) for t in rows.values())<schedule.policy(db)['maxExecutors']:return []
    for t in rows.values():
        if only and only!=t['item']:continue
        for key,j in t['jobs'].items():
            if not j.get('ref') or not j.get('chat') or not t.get('coordinatorChat'):continue
            info=dict(item=t['item'],job=key)
            try:
                if pressure and (datetime.datetime.now(datetime.timezone.utc)-datetime.datetime.fromisoformat(
                        j.get('progressAt') or j['since'])).total_seconds()<300:continue
                proof=probe(exe,t,j)
                if not proof:continue
                if proof.get('inspect'):info['inspect']=proof['inspect']
                elif apply:
                    with ledger.transaction(home) as db:
                        info['released']=retire(db,t,key,proof)
                else:info.update(eligible=True,native=proof['card']['status'])
            except (ValueError,KeyError,TypeError,OSError,sqlite3.Error,subprocess.SubprocessError):
                info['inspect']='证据不足，保留原占用'
            out.append(info)
    return out
