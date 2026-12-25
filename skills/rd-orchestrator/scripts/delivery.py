"""Project-scoped Git operations. No fetch, push, force, stash or shared-branch updates."""
import os, re, subprocess, hashlib, json
from pathlib import Path
import projects, schedule
from projects import require

def git(path,*args,ok=(0,)):
    env={k:v for k,v in os.environ.items() if k not in ('GIT_DIR','GIT_INDEX_FILE','GIT_WORK_TREE','GIT_COMMON_DIR')}
    p=subprocess.run(['git','--no-optional-locks','-c','core.quotepath=false','-C',str(path),*map(str,args)],
                     env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=100)
    require(p.returncode in ok,'Git '+args[0]+' 未完成。核实分支、工作树和实际结果，禁止强制覆盖或重试未知写入')
    return p.stdout.decode('utf8').rstrip('\n')

def clean(path):
    return not git(path,'status','--porcelain=v1','--untracked-files=normal')

def verify_root(root,branch,common):
    root=Path(root).resolve(strict=True)
    require(Path(git(root,'rev-parse','--show-toplevel')).resolve()==root and
            Path(git(root,'rev-parse','--path-format=absolute','--git-common-dir')).resolve()==common,
            'Git 工作树或项目归属不符')
    actual=git(root,'branch','--show-current')
    require(actual==branch,f'当前分支 {actual} 与登记 {branch} 不符。用户已指定当前开发分支时，首次 workspace 传 branch 和 reviewed=true。不要修改项目登记或自动切换。')
    git(root,'check-ref-format','--branch',branch)
    for marker in ['MERGE_HEAD','CHERRY_PICK_HEAD','REVERT_HEAD','rebase-merge','rebase-apply']:
        require(not Path(git(root,'rev-parse','--path-format=absolute','--git-path',marker)).exists(),'先处理现有 Git 操作')
    return git(root,'rev-parse','HEAD')

def primary(p):
    root=Path(p['root']).resolve(strict=True)
    common=(root/'.git').resolve(strict=True)
    require(common.is_dir(),'主工作区必须是本项目原始仓库')
    head=verify_root(root,p['personalBranch'],common)
    return root,common,head

def inspect(p):
    root=Path(p['root']).resolve(strict=True)
    actual=git(root,'branch','--show-current')
    head=verify_root(root,actual,(root/'.git').resolve())
    return dict(projectId=p['id'],root=str(root),branch=actual,personalBranch=p['personalBranch'],commit=head,
                integration=p['integrationBranch'],clean=clean(root),environment=p['environment'],
                localTracking=git(root,'rev-parse','--verify','refs/remotes/'+p['remote']+'/'+p['integrationBranch']))

def verify(db,t,strict=False):
    p=projects.bound(db,t)
    w=t.get('workspace')
    require(w and not w.get('removed'),'需登记本版本工作区')
    path=Path(w['path']).resolve(strict=True)
    root=Path(p['root']).resolve(strict=True)
    require(path==root if w['kind']=='primary' else path==private_path(db,t,w['generation']),'工作区路径异常')
    head=verify_root(path,w['branch'],(root/'.git').resolve())
    require(head==w['head'],'提交基线已变化，先人工核实归属')
    # Runtime-only tasks never claim that local source built the running service.
    if w['mode']=='runtime':
        require(w['kind']=='primary','网页操作仅绑定主目录作为项目入口')
    elif strict and t.get('verification',{}).get('kind')=='design':
        old=w.get('preserved',{})
        require(file_states(path,old)==old,'用户已有文件发生变化，先核实当前基线')
        require(not changed_files(path,head)-set(old)-{t['verification']['document']},'纯设计任务不得修改业务代码')
    elif w.get('preserved'):
        old=w['preserved']
        require(file_states(path,old)==old,'用户已有文件发生变化，先核实当前基线')
        if strict or w['mode']=='read':
            require(changed_files(path,head)==set(old),'本单仍有未提交内容或基线变化')
    elif strict or w['mode']=='read':
        require(clean(path),'被测代码存在未提交变更，不能冻结版本')
    return path

def private_path(db,t,v):
    base=projects.home(db).resolve()/'trees'/t['projectId']
    path=base/f"{t['item']}-v{v}"
    require(path.resolve()==path,'团队工作树根路径含重定向')
    return path

def holders(t,data,root):
    return [o['item'] for o in data if o['item']!=t['item'] and o.get('workspace',{}).get('mode')!='runtime' and
            (o.get('integrationOwner') or (o.get('workspace',{}).get('path')==str(root) and not o['workspace'].get('removed'))) and
            (o['stage'] not in {'done','canceled'} or o.get('jobs') or o.get('checkStop')) and o.get('projectId')==t['projectId']]

def assign(db,t,x,data):
    require(t['stage'] in ('plan','build','fix','diagnose'),'当前阶段不能切换工作区')
    mode=x.get('mode')
    require(mode in ('read','write','runtime'),'mode 为 read、write 或 runtime')
    p=projects.bound(db,t)
    import git_maintenance as maintenance
    old=t.get('workspace',{})
    if x.get('branch') is not None:
        branch=maintenance.branch(p,x['branch'])
        require(x.get('reviewed') is True and not x.get('parallel') and mode!='runtime' and
                (not old or old.get('removed') or old['branch']==branch),'指定分支须经本次授权，传 reviewed=true，主树分支必须一致')
        p=dict(p,personalBranch=branch)
    elif old and old.get('kind')=='primary' and old.get('mode')=='read' and mode=='write':
        require(old['branch']==p['personalBranch'],'本次写入需明确指定当前分支')
    if old.get('mode')=='runtime' and old.get('mode')!=mode:
        require(x.get('reviewed') is True and x.get('note','').strip(),'范围变为代码任务，需核实新授权和说明原因')
    require(not x.get('isolate'),'不再按 isolate 创建工作树。仅确需同时编码并分别验证的大需求使用 parallel=true 和 note')
    if mode=='runtime':
        require(not old or old.get('removed') or old.get('mode')=='runtime','不得用运行环境模式覆盖代码工作区')
    if old and not old.get('removed') and (old['mode']==mode or old['mode']=='write'):
        verify(db,t)
        t.pop('workspaceWait',None)
        return
    if old and not old.get('removed') and old['mode']=='read':
        verify(db,t,True)
    if old.get('kind')=='temporary' and not old.get('removed') and old['mode']=='read' and mode=='write':
        old.update(mode='write')
        return
    if mode=='runtime':
        # A running service may belong to the user's current feature branch.
        # This read-only binding never switches branches or permits building.
        root=Path(p['root']).resolve(strict=True)
        branch=git(root,'branch','--show-current')
        common=(root/'.git').resolve(strict=True)
        require(branch and common.is_dir(),'核对本机项目入口和当前分支')
        head=verify_root(root,branch,common)
    else:
        root,common,head=primary(p)
        branch=p['personalBranch']
    path=root
    kind='primary'
    owners=holders(t,data,root)
    writer=any(o['item'] in owners and o.get('workspace',{}).get('mode')=='write' for o in data)
    conflict=mode!='runtime' and (writer or (mode=='write' and owners))
    fork=x.get('parallel') is True
    def eligible(q):
        plan=q.get('review',{})
        return not q.get('smallBatch') and (not plan.get('classified') or plan['size'] in ('L','XL'))
    if fork:
        require(eligible(t),'明确判为微小或一般的需求共用主树，冲突时排队')
        require(mode=='write' and not t.get('smallBatch') and str(x.get('note') or '').strip(),
                '只有并行编码、独立验证的大需求可分叉，请说明必要性')
    large_writer=any(o['item'] in owners and eligible(o) and o.get('workspace',{}).get('mode')=='write' for o in data)
    if conflict and not (fork and large_writer):
        if old.get('mode')=='read' and not old.get('removed'):
            require(t['stage']=='plan' and not t.get('candidate'),'已有候选，先核实原版本，重新规划后再升级')
            t.pop('workspace')
        t['workspaceWait']=dict(mode=mode,owners=owners)
        t['next']='等待主工作区释放，再按最新基线绑定'
        return
    maintenance.setup(t,p,x)
    if t.pop('workspaceWait',None):t['waitingGrant']=True
    if fork and large_writer:
        path=private_path(db,t,t['version'])
        branch=f"{p['temporaryBranchPrefix']}/{t['item']}-v{t['version']}"
        git(root,'check-ref-format','--branch',branch)
        require(not path.exists() and not path.is_symlink(),'目标工作树已存在，先核实原操作')
        path.parent.mkdir(parents=True,exist_ok=True)
        git(root,'worktree','add','-b',branch,path,head)
        verify_root(path,branch,common)
        kind='temporary'
    t['workspace']=dict(path=str(path),branch=branch,kind=kind,mode=mode,base=head,head=head,generation=t['version'])
    if kind=='primary' and mode!='runtime' and not clean(path):
        require(maintenance.active(t) or not git(path,'diff','--cached','--name-only'),'已有暂存内容不能混入，需核实归属或显式隔离')
        t['workspace']['preserved']=file_states(path,changed_files(path,head))
    t['next']='按本单工作区和项目指南执行'

def commit(db,t,x):
    import rd
    require(t['stage'] in ('build','fix') and t['workspace']['mode']=='write','仅开发和修复可提交')
    p=projects.bound(db,t)
    path=verify(db,t)
    j=t['jobs'][x['job']]
    require(not t.get('checkStop') and not t.get('handoffs'),'存在待核实的任务写入')
    require(not j.get('jointCheck'),'联调仅核验，禁止提交')
    leases=[k for k in j['resources'] if k.startswith('file:')]
    measured=None
    if t.get('verification',{}).get('kind')=='self':
        measured=j.get('after',{}).get('code')
        require(measured and j['after']==j.get('before') and file_states(path,measured['files'])==measured['files'],
                '先完成同版自测，修改后重新核验')
    files=rd.names(x,'files')
    message=rd.val(x,'message',500)
    require(p.get('autoCommit') and re.search('[\u4e00-\u9fff]',message),'请核对本项目提交策略及中文说明')
    require(not git(path,'diff','--cached','--name-only'),'已有暂存，请先核实归属')
    targets=[]
    for f in files:
        item=(path/f).resolve()
        require(not Path(f).is_absolute() and item.is_relative_to(path) and not item.is_dir() and
                not (path/f).is_symlink() and '..' not in Path(f).parts,'只能按工作区相对文件路径提交')
        rel=item.relative_to(path).as_posix()
        protected=[*p.get('protected',[]),*t['workspace'].get('preserved',{})]
        require(rel.casefold() not in [s.casefold() for s in protected] and
                not rel.startswith('.git/') and not rel.startswith('.env'),'受保护文件不允许自动提交')
        resource=rd.key('file:'+str(item))
        require(any(resource==k or resource.startswith(k+'/') for k in leases),'文件不在本次开发岗位的写入范围')
        require(not measured or rel in measured['files'],'文件不在本轮自测范围')
        targets.append(':(literal)'+rel)
    git(path,'add','--',*targets)
    require(git(path,'diff','--cached','--name-only'),'没有可提交变更')
    git(path,'commit','--only','-m',message,'--',*targets)
    w=t['workspace']
    w['head']=git(path,'rev-parse','HEAD')
    w.setdefault('commits',[]).append(w['head'])
    j.setdefault('commits',[]).append(w['head'])

def plan_check(t,x):
    """Only a coordinator can opt into one assignment for a bounded, reversible change."""
    import rd
    kind=x.get('verification','independent')
    if kind=='independent':return
    w=t.get('workspace',{})
    mode=x.get('validation','runtime')
    role=x.get('role',rd.QA if kind=='runtime-edit' else None)
    if kind=='design':
        require(t.get('projectId') and t.get('coordinatorChat') and w.get('kind')=='primary'
                and w['mode'] in ('read','write') and t.get('strategy',{}).get('workType')=='research'
                and x.get('documentOnly') is True and not t.get('independentRequired') and not x.get('independentRequired')
                and not t.get('integrationOwner') and not t.get('smallBatch') and not x.get('dataMode')
                and x.get('validation','source')=='source','仅限纯调研或设计文档，实施、数据操作和指定独立验收不可简化')
        doc=x.get('document','')
        if w['mode']=='write':
            require(isinstance(doc,str) and doc.startswith('docs/') and doc.endswith('.md') and
                    not any(a in doc for a in ('..',':',chr(92))) and str(Path(doc).as_posix())==doc,
                    '只写项目 docs 内明确的一份 Markdown 设计文档')
            require(doc not in w.get('preserved',{}),'已有未提交修改，请先核实')
            document_state(t,doc,False)
        else:require(not doc and t.get('mode')=='report','只读调研采用 report 和只读工作区')
        t['verification']=dict(kind='design',role='架构师',label='设计复核',validation='source',document=doc)
        t['owner']='架构师'
        return
    require(t.get('projectId') and t.get('coordinatorChat') and x.get('risk')=='low' 
            and not x.get('independentRequired') and not t.get('integrationOwner'),
            '只可在本单确认低风险、无需独立验收的范围内简化')
    if kind=='runtime-edit':
        require(role==rd.QA and w.get('mode')=='runtime' and mode=='runtime','网页修改实测须由测试工程师使用 runtime 工作区')
        label='测试工程师修改并实测'
    else:
        require(kind=='self' and role in rd.ENGINEERS and w.get('mode')=='write' and mode in ('source','runtime'),
                '代码自测须为单一实现岗位和已绑定代码工作区')
        label='工程师自测'
    t['verification']=dict(kind=kind,label=label,role=role,validation=mode,reason=rd.val(x,'note'))
    t['owner']=role

def file_states(path,files):
    out={}
    for name in sorted(files):
        file=path/name
        require(not file.is_symlink() and file.resolve().is_relative_to(path) and not file.is_dir(),
                '自测仅对工作区内的普通文件生效')
        if not file.exists():
            out[name]=None
        else:
            with file.open('rb') as f:out[name]=hashlib.file_digest(f,'sha256').hexdigest()
    return out

def changed_files(path,base):
    files=set(git(path,'diff','--no-renames','--name-only','-z',base,'--').split('\0'))
    files.update(git(path,'ls-files','--others','--exclude-standard','-z').split('\0'))
    return files-{''}

def capture_code(t,j,path):
    import rd
    base=t['workspace']['head']
    files=changed_files(path,base)-set(t['workspace'].get('preserved',{}))
    leases=[k for k in j['resources'] if k.startswith('file:')]
    require(files and all(any(rd.overlap(k,rd.key('file:'+str(path/f))) for k in leases) for f in files),
            '需核实实际变更仅落在已声明文件内，范围扩大改为独立测试')
    return dict(base=base,files=file_states(path,files))

def document_state(t,doc,require_output=True):
    path=Path(t['workspace']['path']).resolve()
    f=path/doc
    require(f.resolve().is_relative_to(path) and not f.is_symlink(),'文档路径无效')
    if require_output:require(f.is_file() and f.stat().st_size>0,'缺少设计文档')
    return dict(file=doc,digest=file_states(path,[doc])[doc])

def check_design(t,path):
    v=t.get('verification',{})
    if v.get('kind')!='design':return
    doc=v['document']
    diff=changed_files(path,t['workspace']['head'])-set(t['workspace'].get('preserved',{}))
    require(not diff-{doc},'方案复核发现其他改动，请核实范围')
    if doc:require(document_state(t,doc)==t['build'].get('document'),'验收文档已变更，请重新复核')

def inline_release(t,j,x):
    import rd
    v=t['verification']
    if v['kind']=='design':
        require(j.get('chat') and j['role']==v['role'] and not j.get('parentRef'),'需要原架构师交付')
        proof=dict(ref=j['ref'],version=t['version'],role=v['role'],rounds=t['rounds'],
                   evidence=rd.val(x,'evidence',500),observed={})
        if v['document']:proof['observed']['document']=document_state(t,v['document'])
        t['inlineProof']=proof
        return
    require(j.get('chat') and j['role']==v['role'] and not j.get('parentRef') and
            j.get('after') and j['after']==j.get('before'),'需原岗在本次实测前后记录同版证据')
    t['inlineProof']=dict(ref=j['ref'],version=t['version'],rounds=t['rounds'],role=j['role'],
                          observed=j['after'],evidence=rd.val(x,'evidence',500))

def use_proof(t,path):
    v=t['verification']
    record=t.get('inlineProof',{})
    require(record and record['version']==t['version'] and record['rounds']==t['rounds'] and
            record['role']==v['role'] and t['build']['validation']==v['validation'],
            '本次未完成同版本原岗实测，禁止沿用旧证据')
    o=record['observed']
    if v['kind']=='design':
        if 'document' in o:t['build']['document']=o['document']
        check_design(t,path)
    elif v['kind']=='self':
        code=o['code']
        require(changed_files(path,code['base'])-set(t['workspace'].get('preserved',{}))==set(code['files']) and
                file_states(path,code['files'])==code['files'],'实测后代码变化，请按本次提交复验')
    else:
        require(o.get('runtimeDigest')==t['build']['runtimeDigest'],'实测对象与候选摘要不符')
    t['testRef']=record['ref']
    t['build']['evidence']=record['evidence']
    if v['validation']=='runtime':
        t['runtimeProof']=dict(ref=t['testRef'],observed=o,candidate=t['candidate'])
    t.pop('inlineProof')

def candidate(db,t,x):
    p=projects.bound(db,t)
    w=t['workspace']
    mode=x.get('validation','runtime')
    require(mode in ('source','runtime'),'验收类型无效')
    path=verify(db,t,True)
    if w['mode']=='runtime':
        require(mode=='runtime' and re.fullmatch('[0-9a-f]{64}',str(x.get('runtimeDigest',''))),
                '纯运行环境验收需要实际被测内容的 SHA-256，不能证明源码已通过')
    t['build']=dict(head=w['head'],version=t['version'],path=str(path),validation=mode,
                    environment=p['environment'],candidate=x['candidate'],skills=t['skillVersion']['team'])
    if w.get('preserved'):
        t['build']['localBaseline']=hashlib.sha256(json.dumps(w['preserved'],sort_keys=True).encode()).hexdigest()
    if w['mode']=='runtime':t['build']['runtimeDigest']=x['runtimeDigest']
    t.pop('runtimeProof',None)
    if t.get('verification'):use_proof(t,path)

def integrate(db,t,data):
    import rd
    require(t['stage']=='integrate' and not t.get('checkStop') and not rd.waits(t),'当前不可集成')
    require(any(r.get('step')=='integrate' and r['item']==t['item'] for r in rd.available(db,data)),'主工作区另有持有者或前序集成需求')
    w=t['workspace']
    verify(db,t,True)
    p=projects.bound(db,t)
    root,_,head=primary(p)
    require(clean(root) and not holders(t,data,root),'主工作区有其他需求或修改，留在集成队列')
    require(w['kind']=='temporary' and t['build']['head']==w['head'],'待集成版本不一致')
    # merge-tree computes conflicts without ever writing the primary index or files.
    if git(root,'merge-base',head,w['head'])!=w['head']:
        git(root,'merge-tree','--write-tree',head,w['head'])
        require(git(root,'rev-parse','HEAD')==head and clean(root),'主分支已更新')
        additions=git(root,'diff','--name-only','--diff-filter=ACRT','-z',head,w['head']).split('\0')
        for rel in additions:
            if rel and ((root/rel).exists() or (root/rel).is_symlink()):
                require(git(root,'ls-files','--',':(literal)'+rel),'目标与本地未跟踪或忽略的文件冲突')
        git(root,'merge','--no-overwrite-ignore','--no-edit','-m',f"集成需求 #{t['item']}",w['head'])
    new=git(root,'rev-parse','HEAD')
    git(root,'merge-base','--is-ancestor',w['head'],new)
    t['temporary']=w
    t['workspace']=dict(kind='primary',path=str(root),base=head,head=new,mode='write',
                        branch=p['personalBranch'],generation=t['version'])
    t['stage']='build'
    t['integrationOwner']=True
    t['preIntegration']=dict(candidate=t['candidate'],evidence=t['evidence'])
    rd.reset_check(t)
    x=dict(op='candidate',candidate=f"integrated-{t['item']}-{new}-{t['version']}",
           validation=t['build']['validation'])
    import devcheck
    if x['validation']=='runtime' and devcheck.pending(t):
        t.update(next='集成后提交或工作区已变，原岗重验主路径再提交验收',candidate='',evidence='')
        return
    rd.apply(t,x,data,db)
    candidate(db,t,x)

def pending_tree(t):
    w=t.get('temporary') or t.get('workspace') or {}
    return t['stage'] in ('done','canceled') and w.get('kind')=='temporary' and not w.get('removed')

def process_using(path):
    # Return a boolean only. Never retain process command lines.
    if os.name!='nt':return True
    cmd=r"""$ErrorActionPreference='Stop'
    $root=$env:RD_CHECK_TREE.Replace('/','\\')
    $found=Get-CimInstance Win32_Process | Where-Object {
      $_.ProcessId -ne $PID -and $_.CommandLine -and
      $_.CommandLine.Replace('/','\\').IndexOf($root,[StringComparison]::OrdinalIgnoreCase) -ge 0
    } | Select-Object -First 1
    if ($found) { 'busy' } else { 'free' }"""
    r=subprocess.run(['powershell.exe','-NoProfile','-NonInteractive','-Command',cmd],
                     env=dict(os.environ,RD_CHECK_TREE=str(path)),capture_output=True,timeout=12)
    return r.returncode!=0 or r.stdout.strip()!=b'free'

def cleanup(db,t,x):
    p=projects.bound(db,t)
    w=t.get('temporary') or t.get('workspace')
    require(pending_tree(t) and x.get('confirmed') is True and p.get('autoCleanup') is True and
            not t.get('jobs') and not t.get('checkStop') and not t.get('handoffs'),
            '仅回收已结束且确认无占用的团队临时工作树')
    require(w['mode'] in ('read','write') and not w.get('preserved'),'保留用户文件或异常工作区')
    if t['stage']=='canceled' or t.get('reportedFailures'):
        require(w['head']==w['base'] and not w.get('commits'),'未验收的代码成果需保留，核实后处理')
    root,_,head=primary(p)
    path=verify(db,dict(t,workspace=w),True)
    require(path!=root and w['branch']==f"{p['temporaryBranchPrefix']}/{t['item']}-v{w['generation']}",'非本单临时分支')
    require(not git(path,'ls-files','--others','--ignored','--exclude-standard','--directory'),'存在被忽略的内容，先核对是否为可回收的本次构建产物')
    require(not any(line.startswith('160000 ') for line in git(path,'ls-files','--stage').splitlines()),'含子模块，保留核实')
    require(not process_using(path),'临时树仍被进程引用或无法确认，保留待查')
    for other in projects.tickets(db).values():
        if other['item']==t['item']:continue
        for field in ('workspace','temporary'):
            o=other.get(field) or {}
            require(not o.get('path') or o.get('removed') or Path(o['path']).resolve()!=path,'另一事项仍登记该目录')
    require(all(s.startswith('H ') for s in git(path,'ls-files','-v').splitlines()),'有特殊索引文件，保留核实')
    require(git(root,'merge-base',w['head'],head)==w['head'],'存在尚未集成的提交，保留工作树')
    require(clean(path) and git(path,'rev-parse','HEAD')==w['head'],'回收前工作树已变化')
    git(root,'worktree','remove',path)
    require(git(root,'rev-parse','refs/heads/'+w['branch'])==w['head'],'分支已变化，保留分支')
    git(root,'branch','-d','--',w['branch'])
    w['removed']=True

import ctypes as ct
from ctypes import wintypes as w

def winapi(name, result, *args):
    fn = getattr(ct.WinDLL("kernel32", use_last_error=True), name)
    fn.restype, fn.argtypes = result, args
    return fn

def process_stamp(pid):
    # Windows process creation time guards against recycling a pid.
    handle = winapi("OpenProcess", w.HANDLE, w.DWORD, w.BOOL, w.DWORD)(0x1000 | 0x100000, False, pid)
    if not handle:
        if ct.get_last_error()==87:
            return None
        raise ct.WinError(ct.get_last_error())
    try:
        if winapi("WaitForSingleObject", w.DWORD, w.HANDLE, w.DWORD)(handle,0)==0:
            return None
        times = (ct.c_ulonglong * 4)()
        if not winapi("GetProcessTimes", w.BOOL, w.HANDLE, *([ct.c_void_p]*4))(handle,*[ct.byref(times,i*8) for i in range(4)]):
            raise ct.WinError(ct.get_last_error())
        return times[0]
    finally:
        close(handle)

def close(handle):
    winapi("CloseHandle", w.BOOL, w.HANDLE)(handle)

def proof(x):
    obj=x['runtime']
    if isinstance(obj,dict) and 'components' in obj:
        require(isinstance(obj['components'],list) and obj['components'] and
                all(isinstance(c,dict) and 'components' not in c for c in obj['components']),'多组件验收需分别核实实际进程或镜像')
        return dict(components=[proof(dict(runtime=c)) for c in obj['components']])
    require(isinstance(obj,dict) and obj.get('deployment','').strip(),'缺运行版本核实依据')
    record=dict(deployment=obj['deployment'][:240])
    if 'pid' in obj:
        pid=int(obj['pid'])
        require(0<pid<=4294967295,'无效 PID')
        stamp=process_stamp(pid)
        require(pid>0 and stamp,'运行进程不可用')
        record.update(pid=pid,stamp=stamp)
    if 'artifact' in obj:
        p=Path(obj['artifact'])
        require(p.is_absolute() and p.is_file(),'构建产物不存在')
        record.update(artifact=str(p.resolve()),digest=projects.digest([p.resolve()]))
        if 'stamp' in record:require(p.stat().st_mtime<=record['stamp']/1e7-11644473600+2,'产物晚于进程，版本待核实')
    if 'image' in obj:
        require(re.fullmatch(r'sha256:[0-9a-f]{64}',obj['image']),'使用实际运行镜像摘要')
        record['image']=obj['image']
    require('image' in record or 'pid' in record,'缺少实际进程或运行镜像')
    return record

def observe(db,t,x):
    import casebook
    if t['stage']=='test' and casebook.required(t):require(casebook.valid(t),'先由测试工程师执行 rd.py test-plan <本次消息ID>，登记全量用例再进行实测')
    j=t['jobs'].get(x.get('job'))
    v=t.get('verification') if t['stage'] in ('build','fix') else None
    require(j and (v or t['stage']=='test' or j.get('jointCheck')) and j['ref'] and j['ref']==x.get('ref'),'请关联已派发的实测任务')
    path=verify(db,t,not v)
    if v:
        require(v['role']==j['role'] and not j.get('parentRef'),'原岗实测不能使用辅助回执')
    source=v and v['validation']=='source'
    require(source or j.get('environmentMode')=='exclusive','运行实测需要独占环境')
    current={} if source else proof(x)
    if v and v['kind']=='self':
        current['code']=capture_code(t,j,path)
    if t['workspace']['mode']=='runtime':
        digest=x['runtime'].get('runtimeDigest')
        require(re.fullmatch('[0-9a-f]{64}',str(digest)) and (v or digest==t['build'].get('runtimeDigest')),
                '实际运行内容与候选摘要不符')
        current['runtimeDigest']=digest
    if x['point']=='before':
        require('before' not in j,'已记录首次观测')
        j['before']=current
    else:
        require(x['point']=='after' and j.get('before')==current,'前后运行版本不同，须作废重测')
        j['after']=current

def isolate_test_data(t,x,resources):
    """One prefix per fresh dispatch. A queued grant or takeover retains the original."""
    import rd, uuid
    require(x.get('dataMode')=='write' and x.get('environmentMode')=='exclusive',
            '新建测试数据需要保留写入与环境独占条件')
    data=x.get('testData')
    if not data:
        prefix=f"QA{t['item']}-V{t['version']}-{uuid.uuid4().hex[:12]}"
        data=dict(prefix=prefix,resource=rd.key('data:'+t['environment']+'/'+t['projectId']+'/qa/'+prefix),
                  scope='仅本轮新建对象。名称使用此前缀加唯一后缀，按本轮实际创建的 ID 操作。接管先核对原记录，不重复创建或修改既有数据。')
        template=None if x.get('jointCheck') else t.get('caseSource',{}).get('copyFrom')
        if template:
            data['copyFrom']=template
            data['scope']='仅通过业务页面只读核对指定模板并复制，确认副本独立且标识与原件不同后才操作副本。副本用本次前缀加唯一后缀。不能复制则按原授权独立新建或报告阻塞。严禁改动、运行或发布原件。'
        x['testData']=data
    allowed={rd.key('data:'+t['dataScope']),data['resource']}
    require(all(not k.startswith('data:') or k in allowed for k in resources),
            'create 不能同时指定已有数据。已有对象用 dataMode=write 和真实 data 资源')
    resources.append(data['resource'])

def resource_keys(db,t,x,resources):
    if not t.get('projectId'):return resources
    p=projects.bound(db,t)
    path=verify(db,t)
    import rd
    joint=x.get('jointCheck')
    if joint:
        verify(db,t,True)
        require(not any(k.startswith(('builder:','schema:','contract:')) for k in resources),'联调不写代码或构建')
    if t.get('maintenance'):
        require(t['workspace']['mode']=='write' and t['workspace']['kind']=='primary','维护仅使用已绑定的本地主树')
        return [rd.key('file:'+str(path))]
    for k in resources:
        if k.startswith('file:'):
            if joint:
                require(k==rd.key('file:'+str(path)),'联调仅锁定本单工作区')
                continue
            require(Path(k[5:]).resolve().is_relative_to(path),'不属于本单工作区')
            require(not any(rd.overlap(k,rd.key('file:'+str(path/f))) for f in t['workspace'].get('preserved',{})),
                    '保留已有改动，请缩小写范围或在规划时隔离重叠修改')
    runtime_only=t['workspace']['mode']=='runtime'
    v=t.get('verification') if t['stage'] in ('build','fix') else None
    if v and v['kind']=='design':
        files=[k for k in resources if k.startswith('file:')]
        expected=[rd.key('file:'+str(path/v['document']))] if v['document'] else []
        require(files==expected and all(k.startswith(('slot:','file:')) for k in resources)
                and not any(x.get(k) for k in ('buildTool','dataMode','accountPool','environmentMode')),
                '只读调研用默认名额，写文档仅登记该文档，不申请业务资源')
        return resources
    if v:
        require(not any(k.startswith(('schema:','contract:')) for k in resources),'契约与结构变更需独立验收')
        require(v['validation']=='source' or x.get('environmentMode')=='exclusive','一次完成运行实测须预留独占环境')
        if runtime_only:
            require(x.get('dataMode')=='write','配置修改需声明 dataMode=write')
        else:
            require(x.get('dataMode')!='write','有业务数据写入风险请先改为独立验收')
    if runtime_only:
        require(not x.get('buildTool') and not any(k.startswith(('file:','builder:')) for k in resources),
                '纯运行任务不可写项目文件或构建，请核实授权后再申请代码工作区')
    elif not joint and x['role'] in ('前端工程师','后端工程师') and t['stage'] in ('build','fix'):
        require(t['workspace']['mode']=='write' and any(k.startswith('file:') for k in resources),'工程师写入需声明本单 file 资源')
    if x.get('dataMode')=='write' and (runtime_only or joint or (t['stage']=='test' and x['role']==rd.QA)):
        require(x.get('environmentMode')=='exclusive','网页写入需要 environmentMode=exclusive')
        scope=rd.key('data:'+t['dataScope'])
        require(any(k.startswith('data:') and not rd.overlap(k,scope) for k in resources),
                '事项 dataScope 已自动登记，不能代替目标。独立验收仅新建用 dataMode=create，无需手填标识。修改已有对象用 write 并传 data:服务/真实对象ID')
    env=x.get('environmentMode')
    if t['stage']=='test' and t['build']['validation']=='runtime' and x['role']==t['tester']:
        require(env=='exclusive','运行验收请预留独占环境')
    if env:
        require(env in ('exclusive','read'),'环境模式无效')
        prefix='service:' if env=='exclusive' else 'service-read:'
        resources+=[rd.key(prefix+v) for v in ['env/'+p['environment'],*p['runtime']['services']]]
        gateway=p['runtime'].get('nginx')
        if gateway:
            # A deployment changes the application, not the shared gateway.
            target='nginx/'+gateway
            if rd.key('service:'+target) not in resources:
                resources.append(rd.key('service-read:'+target))
    if x.get('dataMode')=='write':resources.append('data:'+t['dataScope'])
    if x.get('buildTool')=='maven':resources.append('builder:local/maven')
    if env=='exclusive' and (joint or t['stage']=='test' or x['role']=='实施运维工程师') and not runtime_only:
        resources.append(rd.key('file:'+str(path)))
    aliases=schedule.policy(db).get('localHosts',[])
    for i,a in enumerate(resources):
        kind,part=a.split(':',1)
        host,sep,port=part.partition('/')
        if kind in ('service','service-read') and host in aliases and sep:resources[i]=kind+':localhost/'+port
    return list(dict.fromkeys(resources))

def handle(db,t,x,data):
    op=x['op']
    if op=='observe':return observe(db,t,x)
    if op=='commit':return commit(db,t,x)
    require(not t['jobs'] and not t.get('checkStop'),'仍有在途任务或待核查写入')
    if op=='reconcile-branch':
        require(t['stage']=='integrate' and t['workspace']['kind']=='temporary','仅待集成的临时分支可处理冲突')
        verify(db,t,True)
        t.update(stage='build',candidate='',evidence='',next='在当前临时分支合入个人分支最新提交并解决冲突，然后重新验收')
        t.pop('testRef',None)
        t.pop('runtimeProof',None)
        return
    if op=='adopt':
        require(t['stage'] in ('build','fix','plan') and t['workspace']['mode']=='write' and x.get('reviewed') is True,'须核实新提交和本单归属')
        w=t['workspace']
        p=projects.bound(db,t)
        path=Path(w['path'])
        common=(Path(p['root'])/'.git').resolve()
        head=verify_root(path,w['branch'],common)
        require(x['previous']==w['head'] and x['head']==head and clean(path),'工作区未清理或提交变化')
        git(path,'merge-base','--is-ancestor',w['head'],head)
        require(not git(path,'diff','--name-only',w['head'],head,'--',*p['protected']) if p.get('protected') else True,'存在受保护文件变更')
        w.update(head=head)
        return
    if op=='workspace':
        require(not t.get('verification') or t['workspace']['mode']==x['mode'],'范围变化先切回独立验收')
        return assign(db,t,x,data)
    if op=='integrate':return integrate(db,t,data)
    if op=='cleanup':return cleanup(db,t,x)
    raise ValueError('未知工作区操作')
