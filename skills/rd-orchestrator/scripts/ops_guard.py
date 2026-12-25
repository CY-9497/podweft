"""One scoped, owner-confirmed operation at a time. No HTTP, kubectl or remote writes."""
import time, re
import approval, environments, projects, routing_policy, schedule
from projects import require

OPS=('ops-review','ops-take','ops-result','ops-drop')
ACTS={'jenkins':{'deploy':'构建并部署','rebuild':'重新构建并部署','configure':'修改流水线'},
      'k8s':{'restart':'重启','deploy':'更新镜像','rollback':'回滚','scale':'调整副本','configure':'修改配置'}}
POLICY='read-only / explicit-confirmation'
FIELDS=('targetEnv','system','component','operation','revision','change','impact')
BASE={'event','op','rev','item','version'}
def dispatch_guard(x):
    if x.get('op')!='reserve':return
    if str(x.get('system','')).strip().lower() in ('jenkins','k8s','kubesphere','kubernetes'):
        require(x.get('environmentMode')=='read' and x.get('dataMode')!='write','岗位管理站点仅可只读核查')
    reserved={'jenkins','kubectl','k8s','kubernetes','kubesphere','deployment','deploy','ops','rollout'}
    labels=[str(x.get('buildTool','')),str(x.get('environmentMode',''))]
    for key in x.get('resources',[]) or []:
        kind,_,value=str(key).partition(':')
        labels.append(kind)
        if kind.strip().casefold() in ('service','builder'):labels.append(value.split('/')[0])
    require(not any(a.strip().casefold() in reserved for a in labels) and not set(x)&{'operation','ops','permit','deploy','opsApproval'},
            '岗位只读核查 Jenkins/K8s。实际变更由本单负责人在原卡逐次询问用户，使用 ops-review，不通过 reserve 授权')

def target(db,t,x):
    require(set(x)<=BASE|set(FIELDS)|({'request'} if x['op']=='ops-take' else set()),'变更申请仅允许登记指定字段')
    p={k:routing_policy.safe(x.get(k),240 if k in ('change','impact') else 128) for k in FIELDS}
    system=p['system']
    require(system in ACTS and p['operation'] in ACTS[system],'未知系统或动作，请核对变更范围')
    require(p['component'] in ('backend','frontend'),'逐项确认目标组件')
    e=environments.lookup(db,dict(projectId=t['projectId'],environment=p['targetEnv'],system=system))
    s=e['systems'][system]
    require(s['access']=='read-only' and s['mutation']=='ask-each-time','站点配置不允许按次确认，保持只读')
    p.update(projectId=t['projectId'],site=s['entry'],entry=e['entry'])
    if system=='jenkins':
        job=s.get('jobs',{}).get(p['component'])
        require(job and not {'.','..'}.intersection(job.split('/')) and re.fullmatch(r'(?:/job/[A-Za-z0-9_.-]+)+/',job),'缺少已登记的 Jenkins 作业')
        require(re.fullmatch(r'[a-fA-F0-9]{40}|[a-fA-F0-9]{64}',p['revision']),'使用完整目标 Git 提交或配置摘要，不用浮动分支代替版本')
        p.update(job=job,branchParameter=s.get('branchParameter'),release=s.get('release',{}).get(p['component']))
    else:
        deployment=s.get('workloads',{}).get(p['component'])
        require(deployment and all(s.get(k) for k in ('cluster','namespace','workspace')),'此环境没有对应工作负载，禁止推测')
        require(re.fullmatch(r'(?:sha256:)?[0-9a-fA-F]{64}',p['revision']),'使用完整目标镜像或配置摘要，重启、扩缩容用现有版本摘要')
        p.update(cluster=s['cluster'],namespace=s['namespace'],workspace=s['workspace'],deployment=deployment)
    return p

def ask(db,t,x):
    import rd
    require(t.get('projectId') and t.get('coordinatorChat') and t.get('run') and t.get('mode')=='delivery' and
            t['stage'] in ('plan','build','fix','test') and not t.get('changeDraft') and not t.get('recoveryLimit')
            and not t.get('verification') and not approval.pending(t) and not schedule.prerequisites(t,rd.rows(db)),
            '实际环境变更需绑定交付事项、项目和协调人，先处理依赖、待审事项及单岗验证')
    require(not t.get('opsGrant') and not t.get('opsRunning'),'已有本次授权或未核实的操作，先对账')
    p=target(db,t,x)
    dest=p.get('job') or '/'.join(p[k] for k in ('workspace','cluster','namespace','deployment'))
    a=dict(artifact=f"{p['projectId']} · {p['targetEnv']} · {p['entry']} · {p['site']} · {dest} · {p['revision']}",
           note=f"{ACTS[p['system']][p['operation']]} · {p['component']} · {p['change']}。影响为 {p['impact']}。仅本次，重试需重问。")
    approval.start(t,a,'operations',dict(target=p,coordinator=t['coordinatorChat'],run=t['run'],candidate=t.get('candidate','')))

def decided(t,a,choice):
    require(t['coordinatorChat']==a['coordinator'] and t['run']==a['run'],'负责人或 Run 变化，重新确认')
    if choice=='approve':
        t['opsGrant']=dict(request=a['id'],target=a['target'],version=a['version'],candidate=a['candidate'],
                            coordinator=a['coordinator'],run=a['run'],stage=a['prior'],approvedAt=time.time())
        t['next']='本次变更获准。核对现场后用 ops-take 一次，未执行不能报成功'
    else:
        t['next']='本次不更新环境，保留原需求。若需调整范围须重问'

def busy(t):
    return t.get('opsRunning') or t.get('opsGrant')

def apply(db,t,x,data):
    import rd
    op=x['op']
    if op=='ops-review':return ask(db,t,x)
    request=rd.val(x,'request')
    if op=='ops-result':
        require(set(x)<=BASE|{'request','outcome','note'} and t.get('opsRunning',{}).get('request')==request,
                '仅本次已取用操作可核对结果')
        require(x.get('outcome') in ('succeeded','failed','not-started'),'结果未知请先只读核对，禁止重发')
        t['next']=routing_policy.safe(x.get('note'))
        t['lastOperation']=dict(t.pop('opsRunning'),outcome=x['outcome'],evidence=t['next'])
        return
    grant=t.get('opsGrant')
    require(grant and grant['request']==request,'未获本次明确确认、请求失效或已取用，请先核对原卡')
    if op=='ops-drop':
        require(set(x)<=BASE|{'request','note'},'仅记录放弃原因')
        t['next']=routing_policy.safe(x.get('note'))
        t.pop('opsGrant')
        return
    p=target(db,t,x)
    require(grant['target']==p and all(grant[k]==t.get(k) for k in ('version','run','stage','candidate')) and
            grant['coordinator']==t['coordinatorChat'] and not t.get('jobs') and not rd.waits(t)
            and not t.get('checkStop') and not schedule.prerequisites(t,data),'目标、版本或执行现场变化，禁止沿用批准')
    require(0<=time.time()-grant['approvedAt']<=900,'本次确认超过 15 分钟，放弃后重新询问')
    services=locks(db,p)
    for other in data:
        active=[j['resources'] for j in other.get('jobs',{}).values()]+schedule.fences([other])
        if other.get('opsRunning'):active.append(other['opsRunning']['resources'])
        require(not any(rd.overlap(a,b) for a in services for group in active for b in group),'目标环境正在使用，先等待释放')
    t['opsRunning']=dict(t.pop('opsGrant'),resources=services,takenAt=rd.now())
    t['next']='仅本单负责人可按已确认范围执行一次，结果未知先对账，不重发'

def locks(db,p):
    import rd
    cfg=environments.select(db,p['projectId'],p['targetEnv'])
    return [rd.key('service:'+v) for v in ['env/'+p['targetEnv'],*cfg['services']]]

def guard(t,x):
    dispatch_guard(x)
    if busy(t):
        ok={'sync','note','ops-result'} if t.get('opsRunning') else {'sync','note','ops-drop','ops-take','cancel'}
        require(x['op'] in ok,'当前有待取用授权或执行结果待核对。未执行用 ops-drop 放弃，已取用用 ops-result 登记事实')
        if x['op']=='cancel':t.pop('opsGrant',None)
