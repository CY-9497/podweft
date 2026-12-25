"""Opt-in build dependencies. Only suggest work, never send, reserve, deploy or accept."""
from graphlib import TopologicalSorter, CycleError
from projects import require
from routing_policy import safe

def reset(t,nodes):
    import rd
    require(t['stage']=='build' and not t.get('verification') and not t.get('smallBatch') and not t['jobs']
            and not rd.waits(t) and not t.get('checkStop') and not t.get('handoffs') and not t.get('changeDraft'),
            '仅在常规实施阶段的安全点调整依赖，保留当前在途工作')
    require(type(nodes)==list,'节点应为数组，空数组停用建议')
    if not nodes:
        t.pop('graph',None)
        return
    graph={}
    for node in nodes:
        require(isinstance(node,dict) and set(node)<={'job','role','artifact','after','minutes'},'只接收产物依赖，不接收操作指令')
        job=safe(node.get('job'),72)
        require(job not in graph and node.get('role') in rd.SPECIALISTS,'节点重复或岗位无效')
        after=rd.names(node,'after') if node.get('after') else []
        require(isinstance(node.get('after',[]),list),'前置任务使用数组')
        minutes=node.get('minutes',1)
        require(type(minutes)==int and minutes>0,'耗时估计使用正整数')
        graph[job]=dict(role=node['role'],after=after,artifact=safe(node.get('artifact'),140),minutes=minutes)
    require(all(a in graph for n in graph.values() for a in n['after']),'找不到前置任务')
    try:order=list(TopologicalSorter({k:n['after'] for k,n in graph.items()}).static_order())
    except CycleError:raise ValueError('任务之间存在循环依赖')
    old=t.get('graph',{})
    changed=set()
    if old.get('version')==t['version']:
        for k in order:
            node=graph[k]
            prev=old['nodes'].get(k,{})
            if any(a in changed for a in node['after']) or any(prev.get(f)!=node[f] for f in ('artifact','after','role')):
                changed.add(k)
            elif prev.get('proof'):node['proof']=prev['proof']
    for k in reversed(order):
        graph[k]['remaining']=graph[k]['minutes']+max((n['remaining'] for n in graph.values() if k in n['after']),default=0)
    t['graph']=dict(nodes=graph,order=order,version=t['version'])

def record(t,x,active):
    g=t.get('graph')
    if not g:return
    if g['version']!=t['version'] or t['stage'] in ('done','canceled','test','fix','integrate'):
        t.pop('graph',None)
        return
    if t['stage']!='build' or x['op'] not in ('release','checked') or not active:return
    nodes=g['nodes']
    key=x['job'].strip()
    node=nodes.get(key)
    if not node or node['role']!=active.get('role') or not x.get('completed'):return
    if active.get('jointCheck') and x.get('smokeStatus')!='PASS':return
    if any(row['status']!='PASS' for row in t.get('regressions',{}).get(active['role'],[])):return
    if not active.get('graphReady') or not all(nodes[k].get('proof') for k in node['after']):return
    if isinstance(x.get('evidence'),str) and x['evidence'].strip():
        node['proof']=x['event']
        node.pop('needsProof',None)
    else:node['needsProof']=True

def preview(t):
    import rd
    g=t.get('graph')
    if not g or g['version']!=t['version'] or t['stage']!='build':return {}
    nodes=g['nodes']
    held=rd.waits(t)|t['jobs']
    blocked=bool(t.get('opsRunning') or t.get('opsGrant') or t.get('changeDraft') or t.get('checkStop') or
                 t.get('recoveryLimit') or t.get('handoffs') or t.get('workspaceWait'))
    ready,done,missing,waiting=[],[],[],{}
    roles=set(v['role'] for v in held.values())
    for k in g['order']:
        node=nodes[k]
        if node.get('proof'):done.append(k)
        elif node.get('needsProof'):missing.append(k)
        elif k not in held:
            need=[dep for dep in node['after'] if not nodes[dep].get('proof')]
            if need:waiting[k]=need
            elif not blocked and node['role'] not in roles:ready.append(k)
    ready.sort(key=lambda k:-nodes[k]['remaining'])
    selected=[]
    for k in ready:
        role=nodes[k]['role']
        if role in roles:continue
        roles.add(role)
        selected.append(k)
    return dict(graph=dict(advisory=True,ready=selected,done=done,waiting=waiting,needsProof=missing,
                           active=[k for k in held if k in nodes]))
