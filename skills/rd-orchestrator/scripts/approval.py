"""Versioned planning decisions in the existing ticket transaction. No timer or new Run."""
import uuid
from projects import require
import routing_policy
LABELS={'requirements':'需求范围','prototype':'交互原型','experience':'需求与原型','architecture':'架构取舍',
        'solution':'技术设计与代码实施计划','change':'增量变更','repair':'新修复方案','operations':'环境更新'}
FIELDS=('size','hasUI','reviewMode','reviewSteps','requiredSteps','reviewReason')

def options(x):
    return {k:x[k] for k in FIELDS if k in x}

def policy(x):
    if x.get('workType')=='maintenance':
        require(not x.get('requiredSteps') and not x.get('reviewSteps') and x.get('reviewMode','smart')=='smart' and
                x.get('size','S')=='S' and not x.get('hasUI'),'维护不承接产品审批或功能改动，单独关联原事项')
        x=dict(x,size='S',hasUI=False)
    size=x.get('size','S' if x.get('smallBatch') else 'M')
    ui=x.get('hasUI',True)
    mode=x.get('reviewMode','smart')
    require(size in ('S','M','L','XL') and type(ui)==bool,'规模或界面标识无效')
    require(not x.get('smallBatch') or size in ('S','M'),'大需求不能借小项合办跳过评审')
    require(mode in ('smart','staged','specified','auto'),'审批模式无效')
    normal=['requirements']+(['prototype'] if ui else [])+['solution']
    default={'S':[],'M':[],'L':['experience' if ui else 'requirements','solution'],'XL':normal}[size]
    chosen=x.get('reviewSteps',[])
    forced=x.get('requiredSteps',[])
    for steps in (chosen,forced):
        require(isinstance(steps,list) and all(a in LABELS and a not in ('change','repair','operations') for a in steps),'审批节点无效')
    require(mode!='specified' or chosen,'按需审批需指定节点')
    if mode in ('auto','specified'):
        require(str(x.get('reviewReason') or '').strip(),'核实用户明确选择的审批方式')
    steps=({'smart':default,'staged':normal,'specified':[],'auto':[]}[mode]+chosen+forced)
    if 'experience' in steps and ('requirements' in steps or 'prototype' in steps):
        steps=[s for s in steps if s!='experience']+normal[:-1]
    return dict(size=size,classified='size' in x,hasUI=ui,mode=mode,steps=[k for k in LABELS if k in steps],
                required=forced,reason=x.get('reviewReason',''),accepted={})

def pending(t):
    p=t.get('review',{})
    return next((s for s in p.get('steps',[]) if s not in p.get('accepted',{})),None)

def intent(t):
    if t.get('approval'):
        a=t['approval']
        return dict(awaiting='user',reviewStep=a['step'],request=a['id'],artifact=a['artifact'])
    if t.get('handoffs') or t.get('recoveryLimit') or t.get('slotWait') or t.get('accountWait'):return {}
    if t.get('changeDraft') and not t['jobs'] and t['stage'] not in ('paused','blocked','decision','canceled','done'):
        return dict(awaiting='change-review')
    if t['stage']=='plan' and pending(t) and not t['jobs'] and not t.get('workspaceWait'):
        return dict(nextAction='prepare-review',reviewStep=pending(t))
    return {}

def guard(t,x):
    op=x['op']
    if t.get('approval'):
        require(op in ('answer','sync','note','cancel','guides'),'等待本次明确答复，不能代批或直接恢复')
    if t.get('changeDraft') and op in ('build','commit','candidate','integrate','verdict','reserve','append','revise','review','ruling') and not (op=='reserve' and x.get('role') in t.get('handoffs',{})):
        raise ValueError('先核对待处理的增量，保留原实现')
    if t.get('approval') and op=='cancel':
        require(x.get('wholeTask') is True,'需明确取消整单，审批选项使用 answer')
    if pending(t) and op in ('build','commit','candidate','integrate','adopt','reconcile-branch'):
        raise ValueError('先完成本单审批 · '+LABELS[pending(t)])
    if t.get('changeDraft') and op=='cancel':
        require(x.get('wholeTask') is True,'如需取消整单请核实用户选择；仅放弃增量用 change 重新提交后答复')
    if op=='build' and t.get('review',{}).get('size') in ('L','XL'):
        require(x.get('verification','independent') in ('independent','design'),'较大研发交付保留独立验收')
    if op=='reserve' and t['stage']=='plan' and pending(t) in ('prototype','experience'):
        require(x.get('role')!='测试工程师','原型由前端自检后直接提交用户确认，不派测试工程师')
    if pending(t) and op=='reserve':
        require(t['stage']=='plan' and not x.get('dataMode')=='write' and not x.get('buildTool') and
                not any(k.strip().lower().startswith('file:') for k in x.get('resources',[])),
                '待审时只做分析、设计和独立原型，不写业务源码')
    if op=='revise' and t.get('projectId'):
        require(t['stage'] in ('plan','queued') and not t.get('review',{}).get('accepted'),
                '已有审批或正在实施，请使用 change 增量变更')
    if op=='append' and t.get('review',{}).get('steps'):
        raise ValueError('审批范围内的变更走 change，保留原有结论')

def start(t,x,step,extra=None):
    import rd
    require(not t.get('approval') and not t['jobs'] and not rd.waits(t) and not t.get('checkStop')
            and not t.get('handoffs') and not t.get('workspaceWait'),'请先核实实际执行与未决派工')
    a=dict(id=uuid.uuid4().hex,step=step,version=t['version'],prior=t['stage'],
           artifact=rd.val(x,'artifact',600),summary=rd.val(x,'note',800))
    if extra:a.update(extra)
    t.update(approval=a,stage='decision',next='待确认 · '+LABELS[step])

def review(t,x):
    import rd
    step=rd.val(x,'step')
    require(step==pending(t) and t['stage']=='plan' and t.get('run'),'审批阶段不符或已确认')
    start(t,x,step)

def delta(t,x):
    import rd
    require(t.get('projectId') and t['stage'] in ('build','test','fix','plan','diagnose','escalate')
            and not t.get('recoveryLimit') and not t.get('integrationOwner') and not t.get('workspaceWait'),
            '当前不能应用新范围，先记录影响并核实执行现场')
    criteria=rd.names(x,'criteria')
    require(not set(criteria)&set(t.get('nextBatch',[])),'下一批项目不能重复计入')
    impact=rd.val(x,'impact',500)
    proposal=dict(criteria=criteria,impact=impact,note=rd.val(x,'note',600),
                  affected=rd.names(x,'affected'),origin=rd.val(x,'origin',240))
    require(set(proposal['affected'])<=set(t['criteria'])|set(criteria),'标明受影响的验收项')
    require(set(t['criteria'])^set(criteria)<=set(proposal['affected']),'新增、移除项必须纳入影响范围')
    for k in ("touches","checks"):
        if k in x:proposal[k]=x[k]
    routing_policy.configure({"criteria":criteria},proposal)
    needs_review=not (x.get('risk')=='low' and x.get('reviewed') is True and not x.get('required') and not t.get('review',{}).get('accepted') and set(t['criteria'])<=set(criteria))
    if t['jobs'] or t.get('checkStop') or rd.waits(t) or t.get('handoffs'):
        require(not t.get('changeDraft'),'已有待决变更，核对后合并')
        t.update(changeDraft=dict(proposal=proposal,required=needs_review),next='先完成不受影响的工作，核实受影响派工后处理增量')
        return
    draft=t.pop('changeDraft',{})
    if not needs_review and not draft.get('required'):
        apply_delta(t,proposal)
    else:start(t,x,'change',dict(proposal=proposal))

def apply_delta(t,p):
    import rd
    t.setdefault('changes',[]).append(dict(version=t['version'],prior=t['criteria'],candidate=t['candidate'],
         evidence=t.get('evidence',''),testRef=t.get('testRef'),stage=t['stage'],**p))
    t.update(version=t['version']+1,criteria=p['criteria'],candidate='',evidence='',next='沿用已有实现，仅补变更与相关回归')
    routing_policy.reset(t,p)
    t.pop('build',None)
    t.pop('lastStep',None)
    rd.reset_check(t)
    if t['stage'] in ('plan','build','test'):
        t.update(stage='plan' if t['stage']=='plan' else 'build',owner='研发总负责人')
    elif t.get('repair'):
        for k in ('fixRef','diagnoseRef'):t['repair'].pop(k,None)
        if t['stage']=='escalate':
            t.update(stage='diagnose',owner='架构师',next='保留缺陷次数，复核本次变更与未解决根因')
    if t.get('repair') and (not set(t['repair']['failed'])<=set(t['criteria']) or t.get('repair',{}).get('owner')=='测试工程师'):
        t.update(stage='build',owner='研发总负责人')
        t.pop('repair',None)
    for d in t.get('defects',{}).values():
        if d['criterion'] not in t['criteria'] and d['state']=='open':d['state']='scope-changed'

def answer(t,x):
    import rd
    a=t.get('approval')
    require(a and x.get('request')==a['id'] and a['version']==t['version'] and t['stage']=='decision',
            '找不到对应的待审版本，迟到答复不执行')
    response=rd.val(x,'choice')
    require(response in ('approve','revise','hold','cancel'),'答复无效')
    ref=rd.val(x,'replyRef',240)
    require(all(o['replyRef']!=ref for o in t.get('decisions',[])),'答复已经处理')
    note=rd.val(x,'note',600)
    t.setdefault('decisions',[]).append(dict(a,replyRef=ref,choice=response,feedback=note,at=rd.now()))
    if response=='hold':
        t['next']='暂缓，保留当前审批与已完成工作'
        return
    t.pop('approval')
    step=a['step']
    t.update(stage=a['prior'],next=note)
    if step=='operations':
        import ops_guard
        return ops_guard.decided(t,a,response)
    if response=='cancel':
        if step=='change':
            t.pop('changeDraft',None)
            t.update(next='本次增量已取消，原计划继续')
        else:
            t.update(stage='canceled',next=note)
        return
    if response=='revise':
        t['next']='原岗位只修订本次材料 · '+note
        if step=='change':
            t['changeDraft']=dict(proposal=a['proposal'],required=True,feedback=note,artifact=a['artifact'])
        return
    if step=='change':
        t.pop('changeDraft',None)
        apply_delta(t,a['proposal'])
    elif step=='repair':
        t.setdefault('repairExtensions',[]).append(dict(request=a['id'],rounds=t['rounds'],reason=note))
        t.update(stage='escalate',extraRepair=True,owner='研发总负责人',next='已明确授权一次新方案，负责人核实后裁决')
        t.pop('previous',None)
    else:
        t['review']['accepted'][step]=dict(artifact=a['artifact'],request=a['id'],version=a['version'])
        if pending(t):t['next']='准备 · '+LABELS[pending(t)]
        else:t['next']='已核实审批，按计划推进'

def track(t,x,failed):
    """Keep IDs stable across wording changes to the cause and across scope amendments."""
    import rd
    bugs=t.setdefault('defects',{})
    keys=[]
    for ac in failed:
        key=next((k for k,d in bugs.items() if d['criterion']==ac and d.get('state')!='passed'),None)
        if not key:
            key=f"BUG-{len(bugs)+1:02}"
            bugs[key]=dict(criterion=ac,attempts=0,failures=0)
        d=bugs[key]
        d.update(state='open',candidate=t['candidate'],version=t['version'],failures=d['failures']+1)
        keys.append(key)
    return keys

def retry(t):
    for key in t.get('repair',{}).get('defects',[]):
        t['defects'][key]['attempts']+=1

def ask(cli,exe,n,a,version):
    label=LABELS[a['step']]
    title=f"#{n} · v{a['version']} · {label}"
    cancel={'change':'放弃本次变更','operations':'本次不更新'}.get(a['step'],'取消需求')
    msg=f"{title}\n{a['summary']}\n材料 · {a['artifact']}\n审批编号 · {a['id']}"
    cli(exe,'bot','item','set',n,'--expected-version',version,'--status','needs-you','--comment',msg,
        '--ask',f"是否同意本次{label}?",'--option','同意','--option','打回修改','--option','暂缓','--option',cancel)

def update(cli,exe,card,out):
    board=out['board']
    msg=board['next']
    opts=[]
    if board['status']=='canceled':opts=['--reason',msg]
    if out.get('scopeUpdate'):
        delta=out['scopeUpdate']
        require('doneMeans' in card,'请核实原卡验收条件')
        msg+='。本次影响 · '+delta['impact']
        goal=(card['doneMeans'] or '').rstrip()+'\n当前生效 v'+str(out['version'])+' · '+'、'.join(delta['criteria'])
        opts=['--done-means',goal]
    cli(exe,'bot','item','set',out['item'],'--expected-version',card['version'],*opts,
        '--status',board['status'],'--comment',msg)
