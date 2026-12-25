"""Serialized local account scheduling. Only opaque aliases may enter the ledger."""
import json
import hashlib
from urllib.parse import urlsplit
from pathlib import Path
import re

PART=re.compile(r"[a-z0-9][a-z0-9_.-]{0,63}")

def label(s,n):
    if not isinstance(s,str) or len(s.split('/'))!=n or not all(PART.fullmatch(q) for q in s.split('/')):
        raise ValueError('账号池只接受规范化的小写代号，不接受登录资料')
    return s

def canonical(name):
    if not isinstance(name,str):raise ValueError("账号池名称无效")
    if "://" not in name:return label(name,5)
    try:
        url=urlsplit(name)
        host=url.hostname or ''
        port=url.port
    except ValueError:
        raise ValueError("账号池网址格式不正确") from None
    if (url.scheme not in ("https","http") or url.path not in ('','/') or url.username is not None
        or not re.fullmatch('[a-z0-9.-]+',host) or '?' in name or '#' in name or port==0
        or any(c.isspace() for c in name) or '\\' in name):
        raise ValueError("账号池请使用完整站点根地址，不含用户、路径、查询参数或片段")
    default=443 if url.scheme=='https' else 80
    return url.scheme+'://'+host+(':'+str(port) if port and port!=default else '')

def unique(entries):
    result=dict(entries)
    if len(result)!=len(entries):raise ValueError("账号配置包含重复分组")
    return result

def load(db,requested=None):
    path=Path(db.execute('PRAGMA database_list').fetchone()[2]).parent/'account-pools.json'
    if not path.exists():return {},None
    try:
        cfg=json.loads(path.read_text(encoding='utf-8-sig'),object_pairs_hook=unique)
    except (OSError,ValueError):
        raise ValueError('请核对 account-pools.json 格式和可读性') from None
    if not isinstance(cfg,dict) or set(cfg)-{'pools','authDomain'} or not isinstance(cfg.get('pools'),dict):
        raise ValueError('请检查 pools 或 authDomain 配置')
    shared=label(cfg['authDomain'],1) if 'authDomain' in cfg else None
    pools={}
    selected=None
    for raw,aliases in cfg['pools'].items():
        name=canonical(raw)
        if name in pools:raise ValueError("站点或分组重复")
        if not isinstance(aliases,list):raise ValueError('账号代号需为数组')
        if '://' in name:
            if not shared:raise ValueError("网址分组需声明 authDomain")
            ids=[]
            for pair in aliases:
                if not isinstance(pair,str):raise ValueError("站点账号需为字符串")
                user,sep,pwd=pair.partition('/')
                if not sep or not pwd or not user.strip() or user!=user.strip() or any(ord(c)<32 for c in pair):
                    raise ValueError("站点登录资料格式无效，请检查分隔符和空值")
                code=hashlib.sha256((shared+'\0'+user.casefold()).encode()).hexdigest()[:24]
                alias='account:'+shared+'/id-'+code
                ids.append(alias)
                if requested==(name,alias):
                    selected=dict(origin=name,user=user,password=pwd)
        else:
            domain=name.split('/')[0]
            if domain==shared:raise ValueError("旧代号池与网址池不能混用同一认证域")
            ids=['account:'+domain+'/'+label(a,1) for a in aliases]
        if len(ids)!=len(set(ids)):raise ValueError('同一池中不能重复登记账号')
        pools[name]=ids
    return pools,selected

def inventory(db):
    return load(db)[0]

def assigned_login(db,job):
    site=job.get('accountPool','')
    if '://' not in site:return None
    _,selected=load(db,(site,job['account']))
    if not selected:raise ValueError('已分配账号发生变更，请重新核对派工')
    return selected

def holds(db):
    return {k.removeprefix('hold:'):json.loads(v) for k,v in db.execute(
        "SELECT name,data FROM config WHERE name GLOB 'hold:account:*'")}

def clear(db,account,event):
    if not account.startswith('account:'):raise ValueError('需给出原账号资源键')
    if not event or holds(db).get(account,{}).get('event')!=event:
        raise ValueError('待核实记录已变更，请重新核实')
    db.execute("DELETE FROM config WHERE name=?",('hold:'+account,))

def busy(data):
    return {a:dict(item=t['item'],job=k) for t in data for k,j in t['jobs'].items()
            for a in j['resources'] if a.startswith('account:')}

def direct(db,resources):
    keys=[a for a in resources if a.startswith('account:')]
    if not keys:return
    blocked=holds(db)
    pools=inventory(db)
    managed={a for ids in pools.values() for a in ids}
    domains={a.split('/')[0] for k,ids in pools.items() if '://' in k for a in ids}
    for a in keys:
        if a in blocked:raise ValueError('账号待核实，不可直接使用')
        if a in managed or a.split('/')[0] in domains:raise ValueError('池内身份请按权限范围使用 accountPool 申请')

def allocate(db,data,name):
    pools=inventory(db)
    if not pools.get(name):
        raise ValueError('没有该范围的专用账号，请核实配置与权限，不改用其他身份')
    unavailable=set(busy(data))|set(holds(db))
    return next((a for a in pools[name] if a not in unavailable),None)

def release(db,t,job,x):
    keys=[a for a in job['resources'] if a.startswith('account:')]
    if not keys:return
    status=x.get('accountStatus','unknown' if job['ref'] else 'unused')
    if status not in ('unused','logged-out','online','unknown'):
        raise ValueError('需说明本次账号退出情况')
    if status=='online' and (x.get('completed') or not job.get('ref')):
        raise ValueError('登录冲突不能当成交付')
    if status in ('unknown','online'):
        for a in keys:
            db.execute('INSERT OR REPLACE INTO config VALUES(?,?)',
                       ('hold:'+a,json.dumps(dict(event=x['event'],item=t['item'],reason=status))))
    if status=='online' and job.get('accountPool'):
        # No login, no business action. Schedule a fresh dispatch, never replay a request.
        wait(t,x['job'].strip(),job['accountPool'],job['role'],[a for a in job['resources'] if a not in keys])

def wait(t,job,pool,role,resources):
    t.setdefault('accountWait',{})[job]=dict(pool=pool,role=role,resources=resources)
    t['next']='等待匹配的测试账号，释放或核实后重查'

def clear_wait(t,job):
    t.get('accountWait',{}).pop(job,None)
    if not t.get('accountWait'):t.pop('accountWait',None)

def ready(db,data):
    if not any(t.get('accountWait') for t in data):return []
    try:
        pools=inventory(db)
    except (ValueError,OSError):
        return []  # A broken file cannot prevent a safe release.
    unavailable=set(busy(data))|set(holds(db))
    free=3-sum(len(t['jobs']) for t in data)
    result=[]
    for t in data:
        if free<=0:break
        if t['stage'] not in {'plan','build','test','fix','diagnose'}:continue
        for w in t.get('accountWait',{}).values():
            a=next((a for a in pools.get(w['pool'],[]) if a not in unavailable),None)
            if a:
                result.append(t['item'])
                unavailable.add(a)
                free-=1
                break
    return result

def status(db,data):
    pools=inventory(db)
    pending=holds(db)
    taken=busy(data)
    keys=set(pending)|set(taken)|{a for ids in pools.values() for a in ids}
    accounts={}
    for a in sorted(keys):
        accounts[a]=({'state':'busy',**taken[a]} if a in taken else
                     {'state':'verify','hold':pending[a]} if a in pending else {'state':'free'})
    return dict(pools=pools,accounts=accounts,ready=ready(db,data),
                waiting=[t['item'] for t in data if t.get('accountWait')])
