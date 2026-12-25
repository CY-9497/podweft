"""Local Git maintenance. Verify changes without writing any Git objects or refs."""
from pathlib import Path
import hashlib, re
import delivery, evolution, projects, schedule
from projects import require
from delivery import git

def active(t):
    return t.get('strategy',{}).get('workType')=='maintenance'

def branch(p,name):
    require(isinstance(name,str) and name and not name.startswith(('-', 'refs/')) and
            name.casefold()!=p['integrationBranch'].casefold(),'仅限已明确指定的本地非公共分支')
    return name

def fingerprint(path):
    return hashlib.sha256(git(path,'ls-files','--stage','-z').encode()).hexdigest()

def oid(path,value):
    require(isinstance(value,str) and re.fullmatch('[0-9a-f]{7,64}',value),'提供实际提交哈希')
    return git(path,'rev-parse','--verify',value+'^{commit}')

def setup(t,p,x):
    if not active(t):return
    require(x.get('mode')=='write' and not x.get('parallel') and x.get('reviewed') is True,
            '维护只在指定主工作区，核实本次授权后传 reviewed=true')
    name=branch(p,x.get('branch'))
    require(name==t['strategy']['branch'],'维护分支与入口授权不一致')
    require(t['strategy']['operation']=='inspect' or p.get('autoCommit'),'项目不允许自动修改 Git 历史或分支')
    if t.get('workspace'):return
    path=Path(p['root']).resolve()
    before=delivery.verify_root(path,name,(path/'.git').resolve())
    kind=t['strategy']['operation']
    m=dict(operation=kind,before=before,index=fingerprint(path))
    if kind=='history':
        base=oid(path,x.get('base'))
        require(base!=before and git(path,'merge-base',base,before)==base,'基线必须是调整范围之前的祖先提交')
        require(not git(path,'rev-list','--merges',base+'..'+before),'含合并提交，单独核实范围')
        first=git(path,'rev-list','--reverse',base+'..'+before).splitlines()[0]
        require(not git(path,'branch','-r','--contains',first),'范围包含已推送记录，停止重排')
        m['base']=base
    elif kind=='createBranch':
        dest=branch(p,t['strategy']['newBranch'])
        git(path,'check-ref-format','--branch',dest)
        require(not git(path,'branch','--list',dest),'目标分支已存在')
        m['newBranch']=dest
    t['maintenance']=m

def guard(t,x):
    import rd
    if not active(t):return
    op=x['op']
    require(op in ('new','bind','plan','workspace','guides','reserve','attach','checkpoint','release','sync','note',
                   'cancel','checked','pause','resume','blocked','escalation','priority','depend','unqueue'),
            '仅限本地 Git 维护，业务变更按原研发路径受理')
    if op=='reserve':
        require(t.get('maintenance') and t['stage']=='plan' and not t['jobs'] and
                not (set(rd.waits(t))-{x.get('job')}) and x.get('role') in rd.ENGINEERS and
                not any(x.get(k) for k in ('resources','buildTool','environmentMode','dataMode','accountPool','system','parentRef')),
                '仅派一名开发工程师，不传额外资源，不构建或更新环境')
    if op=='release' and x.get('completed'):
        require(x.get('confirmed') is True and x.get('ref') and x.get('job') in t['jobs'] and
                t['jobs'][x['job']].get('chat') and t['stage']=='plan',
                '核实维护派工和原岗位终态')
    if op=='checked':require(not x.get('completed'),'未核实的维护不能补记通过')

def verify_history(path,before,after,base):
    require(before!=after and git(path,'merge-base',after,base)==base and
            not git(path,'rev-list','--merges',base+'..'+after),'需同一基线的新线性提交链')
    tree=git(path,'rev-parse',after+'^{tree}')
    require(tree==git(path,'rev-parse',before+'^{tree}'),'最终 Git tree 不一致，停止结单')
    ids=git(path,'rev-list','--reverse',base+'..'+after).splitlines()
    require(ids,'缺少新提交')
    return dict(tree=tree,commits=ids)

def complete(db,t,x,ts):
    import rd
    require(schedule.allowed(db,t),'原卡已暂停或变更，先核实')
    m=t['maintenance']
    w=t['workspace']
    p=projects.bound(db,t)
    path=Path(p['root']).resolve()
    after=delivery.verify_root(path,w['branch'],(path/'.git').resolve())
    require(x.get('reviewed') is True and after==oid(path,x.get('head')) and x.get('receipt'),
            '按开发岗终态核实后传 reviewed=true、head、receipt（原回执消息 ID）')
    require(fingerprint(path)==m['index'],'暂存内容改变，先核实')
    if m['operation']=='history':
        m.update(verify_history(path,m['before'],after,m['base']))
    else:
        require(after==m['before'],'原分支发生变化')
        if m.get('newBranch'):
            require(git(path,'rev-parse','--verify','refs/heads/'+m['newBranch'])==after,'目标本地分支指向不符')
    w['head']=after
    delivery.verify(db,t,True)
    require(not any(d.get('receipt')==x['receipt'] for d in
            (o.get('maintenance',{}) for o in projects.tickets(db).values())),'此回执已记入另一维护事项')
    require(re.fullmatch(r'msg_[\w-]+',rd.val(x,'receipt')) and x['ref']!=x['receipt'],'需要原岗位回复编号')
    m.update(after=after,ref=x['ref'],receipt=x['receipt'])
    t.update(stage='done',candidate=after,owner='研发总负责人',next='维护已核验，关闭原卡',evidence=rd.val(x,'note',500),
             build=dict(head=after,validation='git'),verification=dict(kind='maintenance',label='Git 维护核验'))
    evolution.record(db,t,dict(version=t['version'],result='PASS',candidate=after,evidence=t['evidence']),ts)

def reconcile(db,t,x,data,ts):
    """Reconcile a native-closed historical rewrite, never assert new business acceptance."""
    import rd
    rec=schedule.native(db,t['item'])
    require(t['stage']=='plan' and not t.get('workspace') and not t['jobs'] and not rd.waits(t) and
            not any(t.get(k) for k in ('approval','handoffs','checkStop','changeDraft','repair','workspaceWait','nextBatch'))
            and rec.get('status')=='done' and rec.get('chat')==t['coordinatorChat'] and rec['title']==t['title']
            and x.get('reviewed') is True,'仅核对原生已关闭、无在途操作的误重开维护事项')
    p=projects.bound(db,t)
    path=Path(p['root']).resolve()
    require(not delivery.holders(t,data,path),'原项目仍有在途改动')
    head=delivery.verify_root(path,branch(p,x.get('branch')),(path/'.git').resolve())
    before=oid(path,x.get('before'))
    base=oid(path,x.get('base'))
    require(head==oid(path,x.get('head')) and base!=before and git(path,'merge-base',base,before)==base and
            any(v['result']=='PASS' and v.get('head')==before and v['version']<t['version'] for v in evolution.versions(db,t['item'])),
            '需核实原验收记录及同一分支的前后提交')
    proof=verify_history(path,before,head,base)
    require(re.fullmatch(r'msg_[\w-]+',rd.val(x,'receipt')) and x.get('ref')!=x['receipt'] and
            re.fullmatch(r'msg_[\w-]+',rd.val(x,'ref')),'需核实原岗位派工与回复')
    require(t.get('review',{}).get('accepted') and t.get('version',1)>1 and not t.get('candidate')
            and not t.get('independentRequired') and not t.get('review',{}).get('required'),
            '仅支持已核实误用审批的历史维护结单，不能为产品需求补记通过')
    bad=rd.val(x,'misappliedReply')
    decisions=[d for d in t.get('decisions',[]) if d['version']==t['version'] and d['replyRef']==bad]
    require(len(decisions)==1 and set(t['review']['accepted'])=={decisions[0]['step']} and
            t['review']['accepted'][decisions[0]['step']]['request']==decisions[0]['id'],'误用授权与历史决策不匹配')
    decisions[0]['superseded']='只授权 Git 历史整理，不构成设计审批'
    t['review']['accepted'].clear()
    t.update(stage='done',owner='研发总负责人',next='原生维护结单已核对，业务沿用原验收版本',
             maintenance=dict(proof,before=before,after=head,base=base,ref=x['ref'],receipt=x['receipt'],operation='history'),
             candidate=head,evidence=rd.val(x,'note',500),nativeVersion=rec['nativeVersion'],synced=t['rev']+1,
             verification=dict(kind='maintenance',label='已核对本地 Git 维护'))
