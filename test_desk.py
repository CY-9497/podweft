"""Exercise projections against synthetic local records. No real CLI or active chat."""
from unittest import TestCase
from pathlib import Path
from unittest.mock import patch
from tempfile import TemporaryDirectory
from uuid import uuid4
import sqlite3, gzip, json
import desk

class Desk(TestCase):
    def example(self):
        t=dict(item=10,title='review',version=2,testRef='m2',candidate='v2',stage='test',criteria=['x','y'],evidence='current',
               checks={'x':['flow']},smallBatch=True,touches={'x':['orders'],'y':['orders']},
               assessment=dict(result='PASS',version=2,testRef='m2',candidate='v2',passed=['x','y'],observations={'x':{'flow':'ok'}},jointEvidence={'orders':'ok'}))
        return t

    def view(self,t):
        history=desk.trace(t,[('',{'op':'verdict','result':'PASS'})],'')
        return desk.project(t,history,{},'',{})

    def test_active(self):
        r=self.view(self.example())
        self.assertEqual((r['verdict'],r['joint'],r['cases'][0]['observed']),('PASS',{'orders':'ok'},{'flow':'ok'}))
        self.assertIsNone(r['tokens'])

    def test_stale(self):
        for change in [dict(stage='canceled'),dict(stage='plan'),dict(candidate='v3'),dict(testRef='m3'),dict(version=3)]:
            r=self.view(self.example() | change)
            self.assertIsNone(r['verdict'])
            self.assertFalse(r['evidence'])
            self.assertEqual(r['cases'][0]['observed'],{})
            self.assertEqual(r['joint'],{'orders':''})

    def test_execution_health(self):
        j=dict(role='Worker',ref='r',resources=['slot:1'],attention={'stopReason':'timeout'})
        t=self.example()|dict(stage='build',jobs={'sub':j},assessment={},candidate='')
        r=self.view(t)
        self.assertTrue(r['attention'])
        self.assertEqual(r['execution'],'待核实')
        self.assertIn('timeout',r['issues'][0])
        r=self.view(t|dict(jobs={},stage='blocked',checkStop={'sub':{'role':'Worker'}}))
        self.assertTrue(r['attention'])
        self.assertIn('Worker',r['issues'][0])

    def test_same_job_retry_and_wait(self):
        records=[('2026-12-16T00:00:'+str(10+i),r|{'job':'x'}) for i,r in enumerate([
            {'op':'reserve','role':'Worker'},{'op':'reserve','role':'Worker'},{'op':'attach','ref':'r'},
            {'op':'checkpoint','done':'task'},{'op':'checkpoint','done':'again'},{'op':'release','ref':'r','completed':False}])]
        h=desk.trace(self.example(),records,'')
        self.assertEqual(h['unfinished'],1)
        self.assertEqual(h['runs'][0]['delay'],2)
        self.assertEqual(sum(e['op']=='checkpoint' for e in h['timeline']),1)

    def test_metadata(self):
        with TemporaryDirectory() as d:
            base=Path(d)
            self.assertEqual(desk.usage(base,{'a':{1}}),({},None))
            self.assertEqual(list(base.iterdir()),[])
            con=sqlite3.connect(base/'agent-session-domain.db')
            con.executescript("create table journal_items(session_id,codex_thread_id); create table agent_session_records(session_id,record_json); insert into journal_items values ('a','1'),('a','1'),('a','2'),('b','2'),('c','3');")
            con.close()
            (base/'orca-codex-usage.json').write_bytes(gzip.compress(json.dumps({'sessions':[{'sessionId':s,'totalTokens':10} for s in '123']}).encode()))
            rows,_=desk.usage(base,{'a':{1},'b':{2},'c':{1,2}})
            self.assertEqual(rows['a']['usage']['total'],10)
            self.assertTrue(rows['a']['usage']['partial'])
            for key in 'bc':self.assertNotIn('usage',rows.get(key,{}))

    def test_focus(self):
        chat,home=str(uuid4()),str(uuid4())
        with TemporaryDirectory() as d,patch('desk.subprocess.run') as run:
            base=Path(d)
            con=sqlite3.connect(base/'state.sqlite')
            con.execute('create table tickets(id,data)')
            con.execute('insert into tickets values (1,?)',(json.dumps({'coordinatorChat':chat,'chats':{'测试工程师':home}}),))
            con.commit();con.close()
            go=lambda cid:desk.open_chat(base,'cli',1,cid)
            self.assertFalse(go(str(uuid4())))
            run.assert_not_called()
            def response(data):
                return type('R',(),{'returncode':0,'stdout':json.dumps({'result':data}).encode()})
            for flag in ('closed','home'):
                run.return_value=response(dict(bot='测试工程师',chats=[{'id':home,flag:True}]))
                self.assertFalse(go(home))
            run.side_effect=[response(dict(bot=desk.LEAD,chats=[{'id':chat}])),response({'opened':True})]
            self.assertTrue(go(chat))
            self.assertEqual(run.call_args.args[0][1:5],['bot','chats','open',chat])

            run.side_effect=[response(dict(bot=desk.LEAD,chats=[{'id':chat}])),response({'opened':True}),response({'opened':True})]
            self.assertIs(desk.open_chat(base,'cli',1,chat,keep=True),True)
            self.assertEqual(run.call_args.args[0][1:6],['plugin','open','local.podweft','--panel','podweft'])
            run.side_effect=[response(dict(bot=desk.LEAD,chats=[{'id':chat}])),response({'opened':False})]
            self.assertFalse(desk.open_chat(base,'cli',1,chat,keep=True))
            self.assertEqual(run.call_args.args[0][1:4],['bot','chats','open'])

    def test_omit(self):
        for value in ['account password=sample','token: sample','Authorization: sample','bearer sample','https://host/path?key=sample']:
            self.assertNotIn('sample',desk.text(value))

    def stream(self,events,**fields):
        return desk.trace(self.example()|fields,[
            (f'2026-12-16T00:{n//60:02d}:{n%60:02d}+00:00',x)
            for n,x in enumerate(events)],'2026-12-16T00:03:26+00:00')

    def test_live_rounds(self):
        a,b=str(uuid4()),str(uuid4())
        role='前端工程师'
        start=dict(op='reserve',job='fix',role=role,note='修正布局')
        attach=dict(op='attach',chat=a,job='fix')
        end=dict(op='release',job='fix',confirmed=True,completed=True)
        seq=[start,start]
        self.assertEqual([],self.stream(seq)['flow'])
        for i in range(1,13):
            seq.extend([start,attach|dict(ref='m'+str(i)),attach|dict(ref='m'+str(i))])
            seq.extend([end|dict(ref='old'),end|dict(ref='m'+str(i),chat=b)])
            if i==8:seq.append(dict(op='escalation',job='fix',ref='m8',stopReason='timeout'))
            seq.extend([end|dict(ref='m'+str(i),completed=i!=8),end|dict(ref='m'+str(i))])
        seq.extend([start,attach|dict(ref='next',chat=b)])
        h=self.stream(seq)
        runs=[x for x in h['flow'] if x['kind']=='send']
        self.assertEqual(13,len(runs))
        self.assertEqual([a]*12+[b],[x['chat'] for x in runs])
        self.assertEqual(11,sum(x['kind']=='reply' for x in h['flow']))
        self.assertEqual(1,h['unfinished'])
        self.assertEqual([14,14],[x['send'] for x in h['flow'] if x['kind'] in ('alert','stopped')])
        self.assertNotIn('"ref"',json.dumps(h['flow']))

    def test_legacy_not_a_receipt(self):
        a=self.stream([dict(op='reserve',role='测试工程师',job='p'),dict(op='attach',job='p',ref='a'),
            dict(op='release',ref='a',job='p',confirmed=True)])
        self.assertEqual(['send','unknown'],[x['kind'] for x in a['flow']])
        self.assertIsNone(a['flow'][0]['chat'])

    def test_trace_repair(self):
        seq=[]
        def work(role,ref):
            seq.extend([dict(op='reserve',role=role,job='p'),dict(op='attach',job='p',ref=ref,chat=str(uuid4())),
                     dict(op='release',job='p',ref=ref,confirmed=True,completed=True)])
        seq.append(dict(op='candidate'))
        work('测试工程师','t')
        seq.append(dict(op='verdict',result='FAIL',owner='前端工程师'))
        work('前端工程师','fix')
        seq.append(dict(op='candidate'))
        work('测试工程师','t2')
        seq.append(dict(op='verdict',result='PASS'))
        h=self.stream(seq)['flow']
        self.assertEqual([(0,'FAIL'),(5,'PASS')],[(x['send'],x['result']) for x in h if x['kind']=='verdict'])
        self.assertEqual([('修复',2),('复验',2)],[(x['task'],x['cause']) for x in h if 'cause' in x])

    def test_task_titles_keep_business_references_and_punctuation(self):
        for title in ('视图调整（图标与标签间距，关联 #17）','报告（#20 · LIST-02/05～13）',
                      '交接（实施运维+测试）','验收 AC2b (续 #13)','长标题'*60+'（结束）'):
            self.assertEqual(self.view(self.example() | dict(title=title))['title'],title)
        self.assertNotIn('sensitive',desk.task_title('token: sensitive'))
        for raw in ('msg_0123456789ab',str(uuid4())):
            self.assertEqual('测试',desk.task_title('测试 '+raw))

    def test_labels(self):
        for raw in ('#12', 'AC2b','msg_0123456789ab','rd11-ab30-a1bef911a331',str(uuid4())):
            self.assertEqual('测试',desk.label('测试 '+raw))
        self.assertEqual('名称',desk.label('名称（续 #13）'))
        self.assertIn('30 组',desk.label('30 组测试'))
        self.assertNotIn('sensitive',desk.label('token: sensitive'))


    def test_evolution_offline(self):
        build=desk.progression
        def task(i,p,**kw):return dict(item=i,title='事项',version=1,stage='done',projectId=p,**kw)
        rows={1:task(1,'old'),2:task(2,'p'),3:task(3,'p',relatedItem=2),4:task(4,'p',relatedItem=3)}
        rows[2]['version']=2
        rows[2]['title']='新设计（关联 #1）'
        events={2:[('day 1',dict(op='verdict',version=1,result='PASS',evidence='ok')),
                   ('day 2',dict(op='reopen',version=1,note='追加'))]}
        info=build(rows,events,[],2)
        self.assertEqual([r['item'] for r in info['links']],[2,3,4])
        self.assertEqual([r['result'] for r in info['versions']],[None,'PASS'])
        self.assertEqual(info['versions'][0]['reason'],'追加')
        self.assertNotIn('#1',json.dumps(info))
        self.assertEqual(build(rows,{},[dict(item=2,projectId='p',version=2,summary='password=example')],2)['versions'][0]['summary'],'含敏感信息，已省略')
    def test_context_is_not_total_usage(self):
        with TemporaryDirectory() as d:
            root=Path(d)
            con=sqlite3.connect(root/'agent-session-domain.db')
            con.executescript("""create table journal_items(session_id,codex_thread_id,kind,payload_json);
                create table agent_session_records(session_id,record_json);""")
            for chat in ['a','b']:
                for tokens in (321,150):
                    body=json.dumps(dict(body=dict(contextUsage=dict(used=dict(usedTokens=tokens)))))
                    con.execute("insert into journal_items values (?,?,?,?)",(chat,chat,'turn',body))
                con.execute("insert into journal_items values (?,?,?,?)",(chat,chat,'tool-call','{}'))
            con.commit()
            con.close()
            (root/'orca-codex-usage.json').write_text(json.dumps({'sessions':[{'sessionId':'a','totalTokens':500}]}))
            result,_=desk.usage(root,{'a':{1},'b':{1}})
            self.assertEqual(result['a']['usage']['total'],500)
            self.assertEqual(result['b']['activity'],dict(peak=321,turns=2,tools=1))
            self.assertNotIn('usage',result['b'])
            self.assertIn('未收录',result['b']['gap'])

