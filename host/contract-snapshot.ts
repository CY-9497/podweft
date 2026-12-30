// Capture types using fixed sample values, never host values, arbitrary keys,
// CLI arguments, message bodies or stable identifiers. Only the test tool imports this.
type Shape = { [key: string]: true | Shape | [Shape] }
const card: Shape = {
  number: true,
  version: true,
  status: true,
  title: true,
  updatedAt: true,
  owner: { botId: true },
  chat: { id: true },
}
const projections: Record<string, Shape> = {
  status: { app: { running: true }, target: { kind: true }, runtime: { reachable: true, appVersion: true } },
  'bot list': { bots: [{ id: true, name: true, paused: true }] },
  'plugin list': { plugins: [{ pluginKey: true }] },
  'bot chats': { bot: true, chats: [{ id: true, home: true, self: true, closed: true }] },
  'bot item list': { botName: true, botId: true, items: [card] },
  'bot item show': { item: card },
  'orchestration inbox': {
    messages: [
      {
        id: true,
        run_id: true,
        type: true,
        from_handle: true,
        to_handle: true,
        thread_id: true,
        delivered_at: true,
      },
    ],
  },
}
export const commands = Object.fromEntries(Object.keys(projections).map((name) => [name, name.split(' ')]))
type Data = Record<string, unknown>
const object = (value: unknown): value is Data =>
  !!value && typeof value === 'object' && !Array.isArray(value)
function select(shape: Shape, data: Data): Data {
  const result: Data = {}
  for (const [key, field] of Object.entries(shape)) {
    const value = data[key]
    // Optional associations and timestamps may be null for legitimate rows.
    if (value == null) continue
    if (Array.isArray(field) && Array.isArray(value)) {
      const row = value.find(object)
      result[key] = row ? [select(field[0], row)] : []
    } else if (field !== true && !Array.isArray(field) && object(value)) result[key] = select(field, value)
    else if (typeof value === 'string')
      result[key] = key === 'kind' ? 'local' : key === 'appVersion' ? '1.0.0' : 'sample'
    else if (typeof value === 'number') result[key] = 1
    else if (typeof value === 'boolean') result[key] = true
    else result[key] = null
  }
  return result
}
export function projectContract(name: string, data: Data) {
  if (!Object.hasOwn(projections, name)) throw Error('Unsupported host query')
  return select(projections[name], data)
}
export function compareContract(expected: unknown, current: unknown, path = ''): string[] {
  if (Array.isArray(expected)) {
    if (!Array.isArray(current)) return [path]
    if (!expected.length || !current.length) return []
    return compareContract(expected[0], current[0], path + '[]')
  }
  if (object(expected)) {
    if (!object(current)) return [path]
    return Object.entries(expected).flatMap(([k, value]) => {
      const field = path ? path + '.' + k : k
      if (
        current[k] === undefined &&
        [
          'chat',
          'thread_id',
          'delivered_at',
          'to_handle',
          'paused',
          'target',
          'runtime',
          'reachable',
          'appVersion',
        ].includes(k)
      )
        return []
      return compareContract(value, current[k], field)
    })
  }
  return typeof expected === typeof current ? [] : [path]
}
