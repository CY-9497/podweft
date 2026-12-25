"""Bind project and entry together. Keep management endpoints separate from login pools."""
from urllib.parse import urlsplit
import projects
from projects import require

def origin(value):
    u=urlsplit(value)
    require(u.scheme in ('https','http') and u.hostname and u.username is None and u.password is None,
            '请输入明确的 HTTP(S) 站点')
    return u.scheme+'://'+u.netloc.lower()

def select(db,pid,name=None):
    default=projects.config(db)['projects'][pid]['environment']
    cfg=projects.config(db,'environments')
    name=name or default
    rows=cfg.get('environments',{})
    require(name in rows and (not rows[name].get('projects') or pid in rows[name]['projects'])
            and (name==default or pid in rows[name].get('projects',[])),'环境未登记或与项目不符')
    e=rows[name]
    require(e.get('mode')=='single' and e.get('services'),'环境必须有可协调的服务')
    return e

def lookup(db,x):
    pid=projects.match(db,x['projectId'])
    cfg=projects.config(db,'environments')
    default=projects.config(db)['projects'][pid]['environment']
    ids=[k for k,v in cfg['environments'].items() if k==default or pid in v.get('projects',[])]
    name=x.get('environment')
    if 'entry' in x:
        matches=[k for k in ids if origin(select(db,pid,k)['entry'])==origin(x['entry'])]
        require(len(matches)==1 and (not name or name==matches[0]),'入口不唯一或与环境不符，先核对项目及实际运行站点')
        name=matches[0]
    if not name:return dict(projectId=pid,default=default,choices=[dict(environment=k,entry=origin(select(db,pid,k)['entry'])) for k in ids])
    e=select(db,pid,name)
    result=dict(projectId=pid,environment=name,entry=origin(e['entry']),services=e['services'])
    if name in cfg.get('upstreams',{}):result['upstream']=cfg['upstreams'][name]
    for k in ('localAI','nginx','fallback','note'):
        if k in e:result[k]=e[k]
    for key,source in e.get('systems',{}).items():
        if x.get('system') and key!=x['system']:continue
        system=cfg['systems'][source['site']]
        base=origin(system['url'])
        item={'entry':base}
        if key in ('jenkins','k8s'):
            from ops_guard import POLICY
            item['policy']=POLICY
            item['access']=system.get('access','read-only')
            item['mutation']=system.get('mutation','ask-each-time')
            for k in ('cluster','workspace'):
                if k in system:item[k]=system[k]
            if key=='jenkins':
                for k in ('branchParameter','release'):
                    if k in source:item[k]=source[k]
        if system.get('poolRef'):item['accountPool']=origin(system['poolRef'])
        for prop in ('namespace','group','dataIds','jobs','workloads','logHint','note','webRoot','routes','project'):
            if prop in source:item[prop]=source[prop]
        result.setdefault('systems',{})[key]=item
    if x.get('system'):require(result.get('systems'),'此环境未登记该系统，核实后再查')
    return result
