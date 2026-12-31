// Export the same synthetic fixture used by the browser suite as one static,
// read-only HTML page. Styles, the panel script and the data are inlined so
// the file opens without Orca or this checkout and carries no local paths.
import { realpathSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import { start, deactivate } from '../worker.mjs'
import { seedPanel } from '../tests/panel-data.mjs'
if (process.argv.length > 3 || (process.argv[2] && !/\.html$/i.test(process.argv[2])))
  throw Error('npm run preview -- [输出.html]')
const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'podweft-preview-')))
const out = process.argv[2] ? resolve(process.argv[2]) : home + '.html',
  base = join(home, '.orca-rd'),
  cache = join(home, 'Orca')
const paths = { home, base, cache, db: join(base, 'state.sqlite') }
const methods = new Map()
mkdirSync(cache)
try {
  start(
    {
      storage: new Map(),
      commands: { register() {} },
      panels: { handle: (k, v) => methods.set(k, v), post() {} },
      log() {},
    },
    paths,
    async (group, verb) => {
      if (group === 'status') return { app: { running: true }, target: { kind: 'local' } }
      if (group === 'bot' && verb === 'list') return { bots: [{ id: 'demo', name: '前端工程师' }] }
      throw Error('Only local preview data available')
    },
  )
  const request = (key, v = {}) => methods.get('pw.' + key)(v)
  await request('initialize')
  seedPanel(paths)
  const data = {}
  for (const name of [
    'settings',
    'language',
    'resources',
    'workflow',
    'list',
    'bots',
    'catalog',
    'diagnostics',
    'setupPreview',
  ])
    data[name] = await request(name)
  Object.assign(data.setupPreview.readiness, { node: 'v22.16.0 (demo)', nodeReady: true })
  const selected = data.settings.settings?.teams?.[data.settings.selected] ?? '研发团队'
  data.teamSettings = await request('teamSettings', { name: selected })
  data.teamAuthority = await request('teamAuthority', { selected })
  for (const { item } of data.list.cards) {
    for (const key of ['run', 'detail']) data[key + item] = await request(key, { item })
  }
  const fixture = JSON.stringify(data).replaceAll('<', '\\u003c')
  const src = new URL('../src/', import.meta.url)
  const read = (name) => readFileSync(new URL(name, src), 'utf8')
  const script = (code) => '<script>\n' + code.replace(/<\/script/gi, '<\\/script') + '\n</script>'
  const mock = `<script>
 const fixture=${fixture}
 window.orca={on(){},plugin:{on(){},async request(key,params={}){
   const method=key.slice(3)
   if ((method==='teamAuthority'||method==='workflow')&&params.confirmed)throw Error('Preview is read-only')
   if(method==='language'&&params.language)fixture.language.language=params.language
   const target=method==='run'||method==='detail'?method+params.item:method
   if(!Object.hasOwn(fixture,target))throw Error('Preview is read-only')
   return structuredClone(fixture[target])
 }}}
 </script>`
  const html = read('sidebar.html')
    .replace(
      /<link rel="stylesheet" href="\.\/([^"]+)" \/>/g,
      (_, name) => '<style>\n' + read(name).trimEnd() + '\n</style>',
    )
    .replace('<title>Podweft</title>', '<title>Podweft · 隔离预览</title>')
    .replace('<script src="./panel.js"></script>', () => mock + '\n' + script(read('panel.js')))
  writeFileSync(out, html, { flag: 'wx' })
  console.log(pathToFileURL(out).href)
} finally {
  deactivate()
  rmSync(home, { recursive: true, force: true })
}
