import { ensure, ValueError } from './collections'
import { casefold } from './strings'
import { Path, UUID } from './runtime'
import type { DispatchJob } from './transition-types'

function field(input: object, key: string): unknown {
  return Object.hasOwn(input, key) ? Reflect.get(input, key) : undefined
}
export function val(input: object, k: string, n = 200) {
  const limit = k === 'note' && n === 200 ? 1000 : n
  const v = field(input, k)
  if (typeof v !== 'string' || !v.trim() || [...v.trim()].length > limit)
    throw new ValueError(k + ' 必填，最多 ' + limit + ' 字', 'missing_field', k)
  return v.trim()
}
export function names(input: object, k: string): string[] {
  const list = field(input, k)
  if (!Array.isArray(list) || !list.length || !list.every((v) => typeof v === 'string' && v.trim()))
    throw new ValueError(k + ' 需要非空字符串数组', 'missing_field', k)
  const values = list.map((v: string) => v.trim())
  ensure(new Set(values).size === values.length, k + ' 存在重复项')
  return values
}
export function key(k: string) {
  const raw = k.trim().replaceAll('\\', '/').replace(/\/+$/, '')
  const s = casefold(raw)
  const sep = s.indexOf(':'),
    kind = s.slice(0, sep),
    part = s.slice(sep + 1)
  ensure(sep !== -1 && !s.split('/').includes('..') && part.trim(), '资源须含类型和稳定标识')
  if (kind === 'service' || kind === 'service-read') {
    const [host, ...tail] = part.split('/')
    if (['localhost', '127.0.0.1', '[::1]', '::1'].includes(host))
      return kind + ':localhost/' + tail.join('/')
  }
  if (kind === 'account') {
    const pair = part.split('/')
    ensure(pair.length === 2 && pair.every((s) => s.trim()), '请使用认证域和稳定账号代号')
  }
  if (kind === 'file') {
    const path = Path(raw.slice(sep + 1))
    ensure(path.isAbsolute(), 'file 资源请用实际绝对路径，不能用相对名称或临时别名')
    return 'file:' + casefold(path.resolve().toPosix().replace(/\/+$/, ''))
  }
  return s
}

interface Route {
  item: number
  coordinatorChat?: string
  parentChat?: string
  entryChat?: string
  intakeId?: string
  requestRef?: string
  usedChats?: string[]
  chats?: Record<string, string>
  jobs: Record<string, Pick<DispatchJob, 'chat' | 'target'>>
}
export function check_chat(t: Route, role: string, input: string, all: readonly Route[], current: object) {
  const chat = UUID(input.replace(/^orca_session_id:/, ''))
  ensure(
    !all.some((o) => [o.coordinatorChat, o.parentChat, o.entryChat].includes(chat)),
    '负责人聊天不能用作专业执行聊天',
  )
  ensure(
    !all.some((o) => o.item !== t.item && o.usedChats?.includes(chat)),
    '其他需求已使用此聊天，核实收件人，禁止继续派发',
  )
  ensure(
    !all.some((o) =>
      Object.values(o.jobs).some((j) => j !== current && (j.chat === chat || j.target === chat)),
    ),
    '此聊天仍有在途派工',
  )
  ensure(!Object.entries(t.chats ?? {}).some(([k, id]) => k !== role && id === chat), '不同角色不能共用聊天')
  return chat
}
export function register_route(t: Route, x: object, all: readonly Route[]) {
  const chat = UUID(val(x, 'coordinatorChat'))
  ensure(
    !all.some((o) => o.coordinatorChat === chat || o.usedChats?.includes(chat)),
    '协调聊天已用于其他需求或专业派工',
  )
  if (Object.hasOwn(x, 'parentChat') || Object.hasOwn(x, 'requestRef')) {
    const parent = UUID(val(x, 'parentChat')),
      ref = val(x, 'requestRef')
    ensure(parent !== chat && !all.some((o) => o.usedChats?.includes(parent)), '无效入口聊天')
    ensure(!all.some((o) => o.requestRef === ref), '原消息已有归属，不可重复受理')
    Object.assign(t, { parentChat: parent, requestRef: ref })
  }
  if (Object.hasOwn(x, 'intakeId')) {
    const id = val(x, 'intakeId')
    ensure(!all.some((o) => o.intakeId === id), '受理号已经关联其他事项')
    t.intakeId = id
  }
  t.coordinatorChat = chat
  return null
}
