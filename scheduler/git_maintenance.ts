import * as R from './runtime'
import * as delivery from './delivery'
import * as evolution from './evolution'
import * as projects from './projects'
import * as rd from './rd'
import * as schedule from './schedule'

export function active(t: any): any {
  return R.get(R.get(t, 'strategy', {}), 'workType') === 'maintenance'
}

export function branch(p: any, name: any): any {
  projects.require(
    R.isKind(name, 'str') &&
      R.nonempty(name) &&
      !R.nonempty(R.startswith(name, ['-', 'refs/'])) &&
      !R.equal(R.casefold(name), R.casefold(R.at(p, 'integrationBranch'))),
    '仅限已明确指定的本地非公共分支',
  )
  return name
}

export function fingerprint(path: any): any {
  return R.hashlib.sha256(R.encode(delivery.git(path, 'ls-files', '--stage', '-z'))).hexdigest()
}

export function oid(path: any, value: any): any {
  projects.require(
    R.isKind(value, 'str') && R.nonempty(R.re.fullmatch('[0-9a-f]{7,64}', value)),
    '提供实际提交哈希',
  )
  return delivery.git(path, 'rev-parse', '--verify', value + '^{commit}')
}

export function setup(t: any, p: any, x: any): any {
  let base: any, before: any, dest: any, first: any, kind: any, m: any, name: any, path: any
  if (!R.nonempty(active(t))) {
    return null
  }
  projects.require(
    R.get(x, 'mode') === 'write' && !R.nonempty(R.get(x, 'parallel')) && R.get(x, 'reviewed') === true,
    '维护只在指定主工作区，核实本次授权后传 reviewed=true',
  )
  name = branch(p, R.get(x, 'branch'))
  projects.require(R.equal(name, R.at(R.at(t, 'strategy'), 'branch')), '维护分支与入口授权不一致')
  projects.require(
    R.at(R.at(t, 'strategy'), 'operation') === 'inspect' || R.nonempty(R.get(p, 'autoCommit')),
    '项目不允许自动修改 Git 历史或分支',
  )
  if (R.nonempty(R.get(t, 'workspace'))) {
    return null
  }
  path = R.Path(R.at(p, 'root')).resolve()
  before = delivery.verify_root(path, name, R.joinPath(path, '.git').resolve())
  kind = R.at(R.at(t, 'strategy'), 'operation')
  m = { operation: kind, before: before, index: fingerprint(path) }
  if (kind === 'history') {
    base = oid(path, R.get(x, 'base'))
    projects.require(
      !R.equal(base, before) && R.equal(delivery.git(path, 'merge-base', base, before), base),
      '基线必须是调整范围之前的祖先提交',
    )
    projects.require(
      !R.nonempty(delivery.git(path, 'rev-list', '--merges', R.plus(base + '..', before))),
      '含合并提交，单独核实范围',
    )
    first = R.at(R.splitlines(delivery.git(path, 'rev-list', '--reverse', R.plus(base + '..', before))), 0)
    projects.require(
      !R.nonempty(delivery.git(path, 'branch', '-r', '--contains', first)),
      '范围包含已推送记录，停止重排',
    )
    m['base'] = base
  } else if (kind === 'createBranch') {
    dest = branch(p, R.at(R.at(t, 'strategy'), 'newBranch'))
    delivery.git(path, 'check-ref-format', '--branch', dest)
    projects.require(!R.nonempty(delivery.git(path, 'branch', '--list', dest)), '目标分支已存在')
    m['newBranch'] = dest
  }
  t['maintenance'] = m
  return null
}

export function guard(t: any, x: any): any {
  let op: any

  if (!R.nonempty(active(t))) {
    return null
  }
  op = R.at(x, 'op')
  projects.require(
    R.has(
      [
        'new',
        'bind',
        'plan',
        'workspace',
        'guides',
        'reserve',
        'attach',
        'checkpoint',
        'release',
        'sync',
        'note',
        'cancel',
        'checked',
        'pause',
        'resume',
        'blocked',
        'escalation',
        'priority',
        'depend',
        'unqueue',
      ],
      op,
    ),
    '仅限本地 Git 维护，业务变更按原研发路径受理',
  )
  if (op === 'reserve') {
    projects.require(
      R.nonempty(R.get(t, 'maintenance')) &&
        R.at(t, 'stage') === 'plan' &&
        !R.nonempty(R.at(t, 'jobs')) &&
        !R.nonempty(R.subtract(R.set(rd.waits(t)), new Set<any>([R.get(x, 'job')]))) &&
        R.has(rd.ENGINEERS, R.get(x, 'role')) &&
        !R.any(
          (function* (): Generator<any> {
            for (const k of [
              'resources',
              'buildTool',
              'environmentMode',
              'dataMode',
              'accountPool',
              'system',
              'parentRef',
            ]) {
              yield R.get(x, k)
            }
          })(),
        ),
      '仅派一名开发工程师，不传额外资源，不构建或更新环境',
    )
  }
  if (op === 'release' && R.nonempty(R.get(x, 'completed'))) {
    projects.require(
      R.get(x, 'confirmed') === true &&
        R.nonempty(R.get(x, 'ref')) &&
        R.has(R.at(t, 'jobs'), R.get(x, 'job')) &&
        R.nonempty(R.get(R.at(R.at(t, 'jobs'), R.at(x, 'job')), 'chat')) &&
        R.at(t, 'stage') === 'plan',
      '核实维护派工和原岗位终态',
    )
  }
  if (op === 'checked') {
    projects.require(!R.nonempty(R.get(x, 'completed')), '未核实的维护不能补记通过')
  }
  return null
}

export function verify_history(path: any, before: any, after: any, base: any): any {
  let ids: any, tree: any
  projects.require(
    !R.equal(before, after) &&
      R.equal(delivery.git(path, 'merge-base', after, base), base) &&
      !R.nonempty(delivery.git(path, 'rev-list', '--merges', R.plus(base + '..', after))),
    '需同一基线的新线性提交链',
  )
  tree = delivery.git(path, 'rev-parse', after + '^{tree}')
  projects.require(
    R.equal(tree, delivery.git(path, 'rev-parse', before + '^{tree}')),
    '最终 Git tree 不一致，停止结单',
  )
  ids = R.splitlines(delivery.git(path, 'rev-list', '--reverse', R.plus(base + '..', after)))
  projects.require(R.nonempty(ids), '缺少新提交')
  return { tree: tree, commits: ids }
}

export function complete(db: any, t: any, x: any, ts: any): any {
  let after: any, m: any, p: any, path: any, w: any

  projects.require(R.nonempty(schedule.allowed(db, t)), '原卡已暂停或变更，先核实')
  m = R.at(t, 'maintenance')
  w = R.at(t, 'workspace')
  p = projects.bound(db, t)
  path = R.Path(R.at(p, 'root')).resolve()
  after = delivery.verify_root(path, R.at(w, 'branch'), R.joinPath(path, '.git').resolve())
  projects.require(
    R.get(x, 'reviewed') === true &&
      R.equal(after, oid(path, R.get(x, 'head'))) &&
      R.nonempty(R.get(x, 'receipt')),
    '按开发岗终态核实后传 reviewed=true、head、receipt（原回执消息 ID）',
  )
  projects.require(R.equal(fingerprint(path), R.at(m, 'index')), '暂存内容改变，先核实')
  if (R.at(m, 'operation') === 'history') {
    R.update(m, verify_history(path, R.at(m, 'before'), after, R.at(m, 'base')))
  } else {
    projects.require(R.equal(after, R.at(m, 'before')), '原分支发生变化')
    if (R.nonempty(R.get(m, 'newBranch'))) {
      projects.require(
        R.equal(delivery.git(path, 'rev-parse', '--verify', 'refs/heads/' + R.at(m, 'newBranch')), after),
        '目标本地分支指向不符',
      )
    }
  }
  w['head'] = after
  delivery.verify(db, t, true)
  projects.require(
    !R.any(
      (function* (): Generator<any> {
        for (const d of (function* (): Generator<any> {
          for (const o of R.items(R.values(projects.tickets(db)))) {
            yield R.get(o, 'maintenance', {})
          }
        })()) {
          yield R.equal(R.get(d, 'receipt'), R.at(x, 'receipt'))
        }
      })(),
    ),
    '此回执已记入另一维护事项',
  )
  projects.require(
    R.nonempty(R.re.fullmatch('msg_[\\w-]+', rd.val(x, 'receipt'))) &&
      !R.equal(R.at(x, 'ref'), R.at(x, 'receipt')),
    '需要原岗位回复编号',
  )
  R.update(m, { after: after, ref: R.at(x, 'ref'), receipt: R.at(x, 'receipt') })
  R.update(t, {
    stage: 'done',
    candidate: after,
    owner: '研发总负责人',
    next: '维护已核验，关闭原卡',
    evidence: rd.val(x, 'note', 500),
    build: { head: after, validation: 'git' },
    verification: { kind: 'maintenance', label: 'Git 维护核验' },
  })
  evolution.record(
    db,
    t,
    { version: R.at(t, 'version'), result: 'PASS', candidate: after, evidence: R.at(t, 'evidence') },
    ts,
  )
  return null
}

// Reconcile a native-closed historical rewrite, never assert new business acceptance.
export function reconcile(db: any, t: any, x: any, data: any, ts: any): any {
  let bad: any, base: any, before: any, decisions: any, head: any, p: any, path: any, proof: any, rec: any

  rec = schedule.native(db, R.at(t, 'item'))
  projects.require(
    R.at(t, 'stage') === 'plan' &&
      !R.nonempty(R.get(t, 'workspace')) &&
      !R.nonempty(R.at(t, 'jobs')) &&
      !R.nonempty(rd.waits(t)) &&
      !R.any(
        (function* (): Generator<any> {
          for (const k of [
            'approval',
            'handoffs',
            'checkStop',
            'changeDraft',
            'repair',
            'workspaceWait',
            'nextBatch',
          ]) {
            yield R.get(t, k)
          }
        })(),
      ) &&
      R.get(rec, 'status') === 'done' &&
      R.equal(R.get(rec, 'chat'), R.at(t, 'coordinatorChat')) &&
      R.equal(R.at(rec, 'title'), R.at(t, 'title')) &&
      R.get(x, 'reviewed') === true,
    '仅核对原生已关闭、无在途操作的误重开维护事项',
  )
  p = projects.bound(db, t)
  path = R.Path(R.at(p, 'root')).resolve()
  projects.require(!R.nonempty(delivery.holders(t, data, path)), '原项目仍有在途改动')
  head = delivery.verify_root(path, branch(p, R.get(x, 'branch')), R.joinPath(path, '.git').resolve())
  before = oid(path, R.get(x, 'before'))
  base = oid(path, R.get(x, 'base'))
  projects.require(
    R.equal(head, oid(path, R.get(x, 'head'))) &&
      !R.equal(base, before) &&
      R.equal(delivery.git(path, 'merge-base', base, before), base) &&
      R.any(
        (function* (): Generator<any> {
          for (const v of R.items(evolution.versions(db, R.at(t, 'item')))) {
            yield R.chain(
              () => R.at(v, 'result') === 'PASS',
              () => R.equal(R.get(v, 'head'), before),
              () => R.at(v, 'version') < R.at(t, 'version'),
            )
          }
        })(),
      ),
    '需核实原验收记录及同一分支的前后提交',
  )
  proof = verify_history(path, before, head, base)
  projects.require(
    R.nonempty(R.re.fullmatch('msg_[\\w-]+', rd.val(x, 'receipt'))) &&
      !R.equal(R.get(x, 'ref'), R.at(x, 'receipt')) &&
      R.nonempty(R.re.fullmatch('msg_[\\w-]+', rd.val(x, 'ref'))),
    '需核实原岗位派工与回复',
  )
  projects.require(
    R.nonempty(R.get(R.get(t, 'review', {}), 'accepted')) &&
      R.get(t, 'version', 1) > 1 &&
      !R.nonempty(R.get(t, 'candidate')) &&
      !R.nonempty(R.get(t, 'independentRequired')) &&
      !R.nonempty(R.get(R.get(t, 'review', {}), 'required')),
    '仅支持已核实误用审批的历史维护结单，不能为产品需求补记通过',
  )
  bad = rd.val(x, 'misappliedReply')
  decisions = Array.from(
    (function* (): Generator<any> {
      for (const d of R.items(R.get(t, 'decisions', []))) {
        if (!(R.equal(R.at(d, 'version'), R.at(t, 'version')) && R.equal(R.at(d, 'replyRef'), bad))) continue
        yield d
      }
    })(),
  )
  projects.require(
    R.len(decisions) === 1 &&
      R.equal(R.set(R.at(R.at(t, 'review'), 'accepted')), new Set<any>([R.at(R.at(decisions, 0), 'step')])) &&
      R.equal(
        R.at(R.at(R.at(R.at(t, 'review'), 'accepted'), R.at(R.at(decisions, 0), 'step')), 'request'),
        R.at(R.at(decisions, 0), 'id'),
      ),
    '误用授权与历史决策不匹配',
  )
  R.at(decisions, 0)['superseded'] = '只授权 Git 历史整理，不构成设计审批'
  R.clear(R.at(R.at(t, 'review'), 'accepted'))
  R.update(t, {
    stage: 'done',
    owner: '研发总负责人',
    next: '原生维护结单已核对，业务沿用原验收版本',
    maintenance: {
      ...proof,
      before: before,
      after: head,
      base: base,
      ref: R.at(x, 'ref'),
      receipt: R.at(x, 'receipt'),
      operation: 'history',
    },
    candidate: head,
    evidence: rd.val(x, 'note', 500),
    nativeVersion: R.at(rec, 'nativeVersion'),
    synced: R.at(t, 'rev') + 1,
    verification: { kind: 'maintenance', label: '已核对本地 Git 维护' },
  })
  return null
}
