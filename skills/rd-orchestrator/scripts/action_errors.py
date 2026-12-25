"""Stop repeated coordinator mistakes at the existing action boundary."""
import hashlib
import projects
from projects import require

# Only stable, local validation failures. Never replay a failed native send.
OPS=('plan','workspace','reserve','build','candidate','reopen','revise','review','verdict','change','release')

def key(t,ev,actor):
    if not t or not actor or t.get('coordinatorChat')!=actor or t['rev']!=ev.get('rev'):return
    if ev.get('op') not in OPS:return
    return 'action-errors:'+str(t['item'])+':'+ev['op']

def check(db,t,ev,actor):
    name=key(t,ev,actor)
    if not name:return
    seen=projects.get(db,name,{})
    if seen.get('rev')==t['rev'] and seen.get('count',0)>=2:
        import routing_policy
        require(ev.get('correction'),'连续两次失败，已停止该动作。向当前会话报告原因，不改全局配置、不代审批。仅在条件确已改变后传 correction 说明变化。')
        routing_policy.safe(ev['correction'],240)
    return name

def record(db,name,t,error):
    if not name:return
    old=projects.get(db,name,{})
    reason=hashlib.sha256(str(error).encode()).hexdigest()
    count=1
    if old.get('rev')==t['rev'] and old.get('reason')==reason:
        count=old['count']+1
    projects.put(db,name,dict(reason=reason,rev=t['rev'],count=count))
    if count>=2:return '连续两次同类失败，停止重试并反馈负责人。不要读内部脚本、改项目配置或代审批。'

def stopped(db,t):
    return [op for op in OPS
            if (s:=projects.get(db,'action-errors:'+str(t['item'])+':'+op,{})).get('rev')==t['rev'] and s.get('count',0)>=2]
