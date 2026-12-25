"""Event-bound read-only diagnostics. Discard tool contents, keep only error counts."""
import contextlib, datetime as dt, json, os, re, sqlite3
from pathlib import Path

CMD=re.compile(r'^\s*"?(?:[a-z]:[\\/][^"]*?[\\/])?cmd(?:\.exe)?"?\s+(?:/[dsq]\s+)*/c\s+(.+)',re.I|re.S)
PS=re.compile(r'\$(?:[a-z_]\w*|\{[^}]+\})|\b(?:Get-Content|Select-Object|ForEach-Object|Get-ChildItem|Select-String|Where-Object|Set-Location|Get-Item|Test-Path|ConvertFrom-Json)\b',re.I)
BRIDGE=re.compile(r'(?i)\b(?:powershell|pwsh)(?:\.exe)?\b')
TIP='同一轮出现 cmd 与 PowerShell 混用。由执行者选择合适的原生工具，禁止重复执行可能已写入的动作。'
LEVELS=('ok','record','hint','lead')

def classify(events):
    return summarize([when for when,cmd,code in events if mismatch(cmd,code)])

def mismatch(cmd,code):
    m=CMD.match(cmd) if code in (1,255,9009) and isinstance(cmd,str) else None
    return bool(m and not BRIDGE.search(m[1]) and PS.search(m[1]))

def summarize(samples):
    batches=[]
    for when in sorted(t for t in samples if isinstance(t,(int,float))):
        if not batches or when-batches[-1]>2000:batches.append(when)
    first=next((v for i,v in enumerate(batches) if i>=2 and v-batches[i-2]<=300000),None)
    repeats=any(b-a<=300000 for a,b in zip(batches,batches[1:]))
    level='lead' if first is not None else 'hint' if repeats else 'record' if batches else 'ok'
    result=dict(level=level,batches=len(batches),errors=len(samples))
    if first is not None:result['firstAlert']=dt.datetime.fromtimestamp(first/1000,dt.timezone.utc).isoformat()
    return result

def category(cmd,code,head):
    if mismatch(cmd,code):return 'interpreter','interpreter'
    if code==1 and re.search(r'(?i)(?:^|\W)(?:rg(?:\.exe)?\s|git\s+(?:diff|grep)\s)',cmd) and not head.strip():
        return None,None
    # A search for a JS file or ".node" class is not a test invocation.
    runner=re.search(r'''(?i)(?:^|[\s;&|\"'])(?:node(?:\.exe)?(?:\s+|['"]\s+)|(?:npx|pnpm|bun)\s+(?:exec\s+)?playwright\s+test\b)''',cmd)
    family='test' if runner and not re.search(r'(?i)regex parse error',head) else 'shell'
    if re.search(r'(?i)timeout|timed out|超时',head):kind='timeout'
    elif re.search(r'(?i)AssertionError|ERR_ASSERTION|Scenario failed:\s*assertion',head):kind='assertion'
    elif re.search(r'(?i)SyntaxError|ReferenceError|TypeError|ParserError|script-error|regex parse error|parse error',head):kind='script'
    elif re.search(r'(?i)strict mode violation|selector|not a valid selector',head):kind='locator'
    elif re.search(r'(?i)Cannot find module|browser executable|failed to launch',head):kind='environment'
    else:kind='unclassified'
    return (family if family=='test' else kind),kind

BUILD=re.compile(r"""(?ix)(?:^|[\s\\/'";&|])
    (?P<tool>mvnw?(?:\.cmd)?|\$(?:maven|mvn)|(?:pnpm|npm|bun|yarn)(?:\.cmd)?|gradlew?(?:\.bat)?|dotnet)
    [\\'"]*\s+(?P<args>[^\r\n;|>]+)""")
GOAL=re.compile(r'(?i)(?:^|\s)(?:clean|test|verify|package|install|compile|build|typecheck)(?:\s|$)')

def build_key(cmd):
    """Group a build invocation, retaining project, flags, filters and selected tests."""
    if not isinstance(cmd,str):return
    for match in BUILD.finditer(cmd):
        tool=match['tool'].lower().removesuffix('.cmd').removesuffix('.bat')
        args=match['args'].strip().strip("'\"")
        args=re.sub(r'\s+(?:\d|\*|&{1,2})$','',args).strip("'\" ")
        if not GOAL.search(args):continue
        if tool.startswith('$'):
            binding=tool[1:]
            if not re.search(r'(?i)\$'+binding+r"""\s*=[^;\r\n]*\bmvnw?(?:\.cmd)?\b""",cmd[:match.start()]):continue
            tool='mvn'
        return tool,args
COST_TIP='同一耗时构建或测试在本次派工重复至少三次，合计至少两分钟。核对中间改动和新假设，优先定向检查。保留项目规定的完整验证。'

def aggregate(rows):
    # Raw command and the small head of the error are only used in memory.
    from collections import Counter,defaultdict
    groups=Counter(); samples=defaultdict(list); failed=duration=unknown=calls=0
    costly=defaultdict(list)
    for when,cmd,rc,ms,head,state in rows:
        if isinstance(ms,(int,float)) and ms>=20000 and state not in ('running','cancelled','canceled'):
            key=build_key(cmd)
            if key:costly[key].append(ms)
        calls+=1
        if state in ('running','cancelled','canceled') or (rc in (0,None) and state!='failed'):continue
        failed+=1
        if isinstance(ms,(int,float)) and ms>0:duration+=ms
        else:unknown+=1
        family,kind=category(cmd or '',rc,head or '')
        if not family:continue
        groups[kind]+=1
        if family!='unclassified':samples[family].append(when)
    summaries={key:summarize(values) for key,values in samples.items()}
    best=max(summaries,key=lambda k:(LEVELS.index(summaries[k]['level']),summaries[k]['errors']),default=None)
    top=summaries.get(best,summarize([]))
    out=dict(top,family=best,groups=dict(groups),calls=calls,failedCalls=failed,knownFailedMs=duration,unknownDuration=unknown)
    # Never persist command text. Repetition is a review cue, not proof of waste.
    matches=[(len(v),sum(v)) for v in costly.values() if len(v)>=3 and sum(v)>=120000]
    if matches:
        count,duration=max(matches)
        out['repeatedBuild']=dict(count=count,ms=duration)
    return out

def advice(stats):
    if stats.get('family','interpreter')=='interpreter':return TIP
    if stats.get('family')=='test':
        return '同一轮多批测试工具失败。先定位失败组、页面实际状态和首个异常。仅定向复测，保留原断言，最终同版回归。'
    return '同类异常重复出现。核对首错和实际环境，先验证最小步骤，不重放不确定的写入。'

def probe(chat,since,until=None,path=None):
    if not chat or not since:return None
    chat=chat.removeprefix('orca_session_id:')
    try:
        def ms(stamp):return int(dt.datetime.fromisoformat(stamp).timestamp()*1000)
        lo=ms(since)
        hi=ms(until)+999 if until else 2**62
        filename=path or (Path(os.environ['APPDATA'])/'Orca'/'agent-session-domain.db')
        with contextlib.closing(sqlite3.connect(filename.resolve().as_uri()+'?mode=ro',uri=True,timeout=.12)) as con:
            con.execute('PRAGMA query_only=ON')
            rows=con.execute("""SELECT json_extract(payload_json,'$.observedAt'),
                 CASE WHEN json_extract(payload_json,'$.body.exitCode')!=0 OR json_extract(payload_json,'$.body.state')='failed' OR json_extract(payload_json,'$.body.durationMs')>=20000
                   THEN json_extract(payload_json,'$.body.input.command') END,
                 json_extract(payload_json,'$.body.exitCode'),json_extract(payload_json,'$.body.durationMs'),
                 substr(json_extract(payload_json,'$.body.output.head'),1,512),json_extract(payload_json,'$.body.state')
                 FROM journal_items WHERE session_id=? AND kind='tool-call' AND hidden=0 AND json_valid(payload_json)
                 AND json_extract(payload_json,'$.observedAt') BETWEEN ? AND ?""",(chat,lo,hi))
            return aggregate(rows)
    except (KeyError,OSError,ValueError,TypeError,OverflowError,sqlite3.Error):return None

def progress_hint(job,now=None):
    # On demand only. Absence of a checkpoint is not proof of inactivity.
    if not job.get('ref') or not job.get('progressAt'):return
    elapsed=(now or dt.datetime.now(dt.timezone.utc))-dt.datetime.fromisoformat(job['progressAt'])
    if job.get('role') in ('前端工程师','后端工程师') and (job.get('jointCheck') or job.get('development')):
        if elapsed.total_seconds()>=900:
            return dict(minutes=int(elapsed.total_seconds()//60),advice='开发或联调十五分钟未更新。核实已有差异、定向结果或具体阻塞，长构建按实际进度判断，无须重派。')
    if job.get('role')=='测试工程师' and elapsed.total_seconds()>=300:
        return dict(minutes=int(elapsed.total_seconds()//60),advice='超过五分钟没有新检查点。核实主路径进展和阻塞，不重复派工、不自动中断。')

def observe(job):
    """Signal only on severity changes within an assignment. No scheduled work."""
    stats=probe(job.get('chat'),job.get('since'))
    if not stats:return None
    cost=None
    if stats.get('repeatedBuild') and job.get('development') and not job.get('costHint'):
        cost=job['costHint']=dict(role=job['role'],advice=COST_TIP,**stats['repeatedBuild'])
    if not stats['errors']:return cost
    prev=job.get('shellHealth',{}).get('level','ok')
    job['shellHealth']=stats
    if stats['level'] in ('hint','lead') and stats['level']!=prev:
        return dict(role=job.get('role'),advice=advice(stats),**stats)
    return cost

def report(db,t):
    # A prior role chat may be reused. Limit to each attached session's own interval.
    pending={};runs=[]
    for ts,raw in db.execute("""SELECT ts,data FROM events WHERE item=? AND
            json_extract(data,'$.op') in ('reserve','attach','release') ORDER BY rowid""",(t['item'],)):
        evt=json.loads(raw)
        job=evt['job']
        if evt['op']=='reserve':pending[job]=dict(role=evt.get('role'),since=ts)
        elif evt['op']=='attach' and job in pending:
            pending[job].update(chat=evt.get('chat'),ref=evt.get('ref'))
        elif evt['op']=='release' and job in pending:
            x=pending.pop(job)
            if x.get('ref') and x.get('ref')==evt.get('ref'):runs.append(dict(x,until=ts))
    runs.extend(q for q in pending.values() if q.get('ref'))
    for run in runs:
        chat=run.pop('chat',None)
        run['signal']=probe(chat.removeprefix('orca_session_id:') if chat else None,run['since'],run.get('until'))
        run.pop('ref',None)
    return dict(item=t['item'],attempts=runs,coverage=sum(r['signal'] is not None for r in runs),
                timing='按派工统计各类失败。batches 与 errors 对应最高级别一组，knownFailedMs 是有记录的失败调用耗时总和，不是可节省的墙钟时间。')
