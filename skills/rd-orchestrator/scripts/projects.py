"""Local project identities. User focus and event routes are separate records."""
from pathlib import Path
import json, hashlib, re

def require(ok,why):
    if not ok:raise ValueError(why)

def home(db):
    return Path(db.execute('PRAGMA database_list').fetchone()[2]).parent

def config(db,file='projects'):
    path=home(db)/(file+'.json')
    return json.loads(path.read_text(encoding='utf-8-sig')) if path.is_file() else {}

def get(db,key,default=None):
    r=db.execute('SELECT data FROM config WHERE name=?',(key,)).fetchone()
    return json.loads(r[0]) if r else default

def put(db,key,value):
    db.execute('INSERT OR REPLACE INTO config VALUES(?,?)',(key,json.dumps(value,ensure_ascii=False)))

def tickets(db):
    return {n:json.loads(v) for n,v in db.execute('SELECT id,data FROM tickets')}

def match(db,name):
    def norm(s):return re.sub(r'\s+','',s.replace('\\','/').rstrip('/')).casefold()
    candidates=config(db).get('projects',{})
    if name in candidates:return name
    ids=[k for k,p in candidates.items() if norm(name) in {norm(z) for z in [p['name'],p['root'],*p.get('aliases',[])]}]
    require(len(ids)==1,'请明确项目或使用登记的完整目录')
    return ids[0]

def registry(db,pid):
    p=config(db)['projects'][pid]
    env=config(db,'environments').get('environments',{}).get(p['environment'])
    require(env and env.get('mode')=='single','未登记单实例环境')
    require(p['personalBranch']!=p['integrationBranch'],'个人分支和公共分支必须分开')
    require(re.fullmatch('[a-zA-Z0-9_.-]+',pid) and pid not in ('.','..'),'项目 ID 无效')
    return dict(p,id=pid,runtime=env)

def bind(db,chat,key):
    require(not any(t.get('coordinatorChat')==chat for t in tickets(db).values()),'需求协调会话不能改为项目入口')
    require(not any(json.loads(v).get('coordinatorChat')==chat for v, in db.execute("SELECT data FROM config WHERE name LIKE 'intake:%'")),'此会话正在受理需求')
    pid=match(db,key) if key else None
    put(db,'entry:'+chat,pid)
    put(db,'focus:'+chat,None)
    return dict(projectId=pid)

def focus(db,chat,n,source):
    require(source=='user','只有用户明确指向的消息才改变焦点')
    t=tickets(db)[int(n)]
    require(t.get('projectId'),'未绑定项目的历史单须先核实')
    require(get(db,'entry:'+chat) in (None,t['projectId']),'不能改变项目专属入口的归属')
    put(db,'focus:'+chat,dict(item=t['item'],version=t['version'],projectId=t['projectId']))
    return dict(focus=n)

def resolve(db,chat,x):
    ts=tickets(db)
    own=next((t for t in ts.values() if t.get('coordinatorChat')==chat),{})
    fixed=get(db,'entry:'+chat)
    f=get(db,'focus:'+chat) or {}
    options=dict(clarify=True,choices=[dict(item=n,projectId=t.get('projectId'),title=t['title']) for n,t in ts.items()
        if t.get('projectId') and (not fixed or t.get('projectId')==fixed) and t['stage'] not in ('done','canceled')
        and (chat in (t.get('entryChat'),t.get('coordinatorChat'),t.get('parentChat')) or n==f.get('item'))])
    intent=x.get('intent','follow')
    require(intent in ('follow','new','event','query'),'意图无效')
    try:pid=match(db,x['projectId']) if x.get('projectId') else None
    except ValueError:return options
    if pid and fixed and pid!=fixed:return options
    if intent=='event':
        ref=x.get('ref')
        matches=[n for n,t in ts.items() if ref and (ref==t.get('requestRef') or ref==t.get('run') or
            any(ref==j.get('ref') for j in t['jobs'].values()))]
        if len(matches)!=1 or (x.get('item') and x['item']!=matches[0]):return dict(ignore=True)
        t=ts[matches[0]]
        if (pid and pid!=t.get('projectId')) or (x.get('version') and x['version']!=t['version']):return dict(ignore=True)
        return dict(item=t['item'],projectId=t.get('projectId'),coordinatorChat=t.get('coordinatorChat'),version=t['version'])
    if intent=='new':
        pid=pid or fixed or f.get('projectId') or own.get('projectId')
        return dict(projectId=pid) if pid else options
    n=x.get('item') or f.get('item') or own.get('item')
    if pid and not x.get('item') and ts.get(n,{}).get('projectId')!=pid:
        n=own.get('item') if own.get('projectId')==pid else None
    if f.get('intakeId') and not x.get('item') and (not pid or f.get('projectId')==pid):
        return dict(pending=f['intakeId'],projectId=f['projectId'])
    if not n:
        candidates=[a['item'] for a in options['choices'] if (not pid or a['projectId']==pid) and
                    chat in (ts[a['item']].get('parentChat'),ts[a['item']].get('entryChat'))]
        if len(candidates)!=1:return options
        n=candidates[0]
    t=ts.get(n,{})
    if t.get('stage')=='canceled' and intent=='follow':return options
    if not t.get('projectId') or (pid or fixed) not in (None,t.get('projectId')):return options
    if not x.get('item') and f and n==f.get('item') and t['version']!=f.get('version') and own.get('item')!=n:return options
    return dict(item=n,projectId=t['projectId'],stage=t['stage'],version=t['version'],coordinatorChat=t['coordinatorChat'])

def digest(paths):
    h=hashlib.sha256()
    for file in paths:
        h.update(str(file).encode())
        with file.open('rb') as stream:
            for block in iter(lambda:stream.read(1024*512),b''):h.update(block)
    return h.hexdigest()

def guides(root):
    root=Path(root)
    scripts=Path(__file__).resolve().parents[1]
    names=['rd-orchestrator','requirement-manager','quality-gate','progress-report','task-recovery','context-manager','resource-manager']
    team=[scripts.parent/k/'SKILL.md' for k in names]
    for name in ('prototype-design','architecture-design','implementation-plan','approval-manager','opensource-integration','environment-diagnosis','fault-diagnosis','project-onboarding'):
        team.extend((scripts.parent/name).rglob('*.md'))
    team+=list((scripts/'references').glob('*.md'))+[a for a in (scripts/'scripts').glob('*.py') if not a.name.startswith('test_')]+list((scripts/'scripts').glob('*.cjs'))
    files=[root/'AGENTS.md',root/'wiki/index.md']
    for folder in ('.agents/skills','.zcode/skills'):files.extend((root/folder).glob('*/SKILL.md'))
    files=sorted(p for p in files if p.is_file())
    return dict(team=digest(sorted(p for p in team if p.is_file())),project=digest(files),files=list(map(str,files)))

def assign(db,t,x,data):
    if t.get('parentChat'):
        parent=next((a for a in data if a.get('coordinatorChat')==t['parentChat']),{})
        t['entryChat']=parent.get('entryChat',t['parentChat'])
    elif t.get('coordinatorChat'):t['entryChat']=t['coordinatorChat']
    if not x.get('projectId'):return
    pid=match(db,x['projectId'])
    require(match(db,x['project'])==pid,'项目与项目编号冲突')
    p=registry(db,pid)
    import environments
    env=x.get('environment') or p['environment']
    runtime=environments.select(db,pid,env)
    p.update(environment=env,runtime=runtime)
    t.update(projectId=pid,environment=env,project=p['name'],policyHash=fingerprint(p),
             skillVersion=guides(p['root']),dataScope=f"{pid}/item-{t['item']}",attemptCount=0)

def fingerprint(p):
    return hashlib.sha256(json.dumps(p,sort_keys=True).encode()).hexdigest()

def bound(db,t):
    import environments
    p=registry(db,t['projectId'])
    if t.get('environment'):
        p.update(environment=t['environment'],runtime=environments.select(db,t['projectId'],t['environment']))
    require(t['policyHash']==fingerprint(p),'项目配置变化，先核实原工作区和分支策略')
    return p
